import type {
  AbcClass,
  CurrentStockEntry,
  FmsClass,
  HeaderMatchStatus,
  InventoryCategoryBreakdown,
  InventoryClassSummary,
  InventoryItemScope,
  InventoryMonthlyPoint,
  InventoryPartAnalytics,
  InventoryPriceSegment,
  InventoryPurchaseTypeFilter,
  InventoryReport,
  InventorySettings,
  InventoryStatus,
  InventoryWindow,
} from '../types';
import {
  escapeCsvCell,
  normalizeCode,
  parseNumber,
  type ParsedIssueReport,
  type ParsedOpenJobCards,
} from './reportEngine';

const INVENTORY_SETTINGS_KEY = 'nitol_inventory_settings_v2';
const LEGACY_INVENTORY_SETTINGS_KEY = 'nitol_inventory_settings_v1';

export const DEFAULT_INVENTORY_SETTINGS: InventorySettings = {
  window: '12m',
  priceSegment: 'mrp',
  purchaseType: 'ALL',
  itemScope: 'parts',
  reorderCoverDays: 10,
  targetStockMonths: 1,
};

export function loadInventorySettings(): InventorySettings {
  try {
    const rawV2 = localStorage.getItem(INVENTORY_SETTINGS_KEY);
    const rawLegacy = !rawV2 ? localStorage.getItem(LEGACY_INVENTORY_SETTINGS_KEY) : null;
    const raw = rawV2 ?? rawLegacy;
    if (!raw) return DEFAULT_INVENTORY_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<InventorySettings>;
    const isLegacyMigration = !rawV2 && Boolean(rawLegacy);
    return {
      window:
        parsed.window && ['12m', '6m', '3m', '30d', 'all'].includes(parsed.window)
          ? parsed.window
          : DEFAULT_INVENTORY_SETTINGS.window,
      priceSegment:
        parsed.priceSegment && ['mrp', 'pts', 'otc'].includes(parsed.priceSegment)
          ? parsed.priceSegment
          : DEFAULT_INVENTORY_SETTINGS.priceSegment,
      purchaseType:
        parsed.purchaseType && ['ALL', 'FP', 'LP'].includes(parsed.purchaseType)
          ? parsed.purchaseType
          : DEFAULT_INVENTORY_SETTINGS.purchaseType,
      itemScope:
        parsed.itemScope && ['parts', 'lubricant', 'all'].includes(parsed.itemScope)
          ? parsed.itemScope
          : DEFAULT_INVENTORY_SETTINGS.itemScope,
      reorderCoverDays:
        !isLegacyMigration &&
        typeof parsed.reorderCoverDays === 'number' &&
        parsed.reorderCoverDays >= 1
          ? Math.min(180, Math.round(parsed.reorderCoverDays))
          : DEFAULT_INVENTORY_SETTINGS.reorderCoverDays,
      targetStockMonths:
        !isLegacyMigration &&
        typeof parsed.targetStockMonths === 'number' &&
        parsed.targetStockMonths >= 0.1
          ? Math.min(12, Math.round(parsed.targetStockMonths * 10) / 10)
          : DEFAULT_INVENTORY_SETTINGS.targetStockMonths,
    };
  } catch {
    return DEFAULT_INVENTORY_SETTINGS;
  }
}

export function saveInventorySettings(settings: InventorySettings): void {
  try {
    localStorage.setItem(INVENTORY_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findExactIdx(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const idx = normalized.indexOf(normalizeHeader(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function findIdx(headers: string[], aliases: string[]): number {
  const exact = findExactIdx(headers, aliases);
  if (exact !== -1) return exact;
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const idx = normalized.findIndex((h) => h.includes(target));
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface ParsedCurrentStock {
  entries: CurrentStockEntry[];
  byCode: Map<string, CurrentStockEntry>;
  stockUpdatedAt: string;
  warehouseUpdatedAt: string;
  headerStatus: HeaderMatchStatus;
}

export function parseCurrentStockTab(rows: string[][], tabName: string): ParsedCurrentStock {
  if (rows.length === 0) {
    return {
      entries: [],
      byCode: new Map(),
      stockUpdatedAt: '',
      warehouseUpdatedAt: '',
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Itemcode', 'Qty'],
      },
    };
  }

  // Detect header row (Current Stock uses Row 2 index 1 with Row 1 D1/Q1 metadata;
  // Tongi_Stock or other tabs may put headers directly on Row 1 index 0)
  const scoreHeaderRow = (row: string[] | undefined): number => {
    const cells = (row || []).map(normalizeHeader);
    let score = 0;
    for (const t of [
      'itemcode',
      'item code',
      'part no',
      'mrp',
      'qty',
      'discription',
      'description',
      'group',
      'f l',
      'fl',
      'location',
      'spd stock',
      'ob spd stock',
    ]) {
      if (cells.some((c) => c === t || c.includes(t))) score += 1;
    }
    return score;
  };

  let headerIdx = 1;
  const row2Score = scoreHeaderRow(rows[1]);
  const row1Score = scoreHeaderRow(rows[0]);
  if (row2Score < 2) {
    let best = row1Score > 0 ? 0 : 1;
    let bestScore = row1Score;
    const scanLimit = Math.min(rows.length, 6);
    for (let i = 1; i < scanLimit; i++) {
      const s = scoreHeaderRow(rows[i]);
      if (s >= bestScore) {
        bestScore = s;
        best = i;
      }
    }
    headerIdx = best;
  }

  // Row 1 (index 0): Metadata cells D1 (index 3) and Q1 (index 16) when header is below Row 1
  const metaRow = headerIdx > 0 ? rows[0] || [] : [];
  const stockUpdatedAt = headerIdx > 0 ? (metaRow[3] ?? '').trim() : '';
  const warehouseUpdatedAt = headerIdx > 0 ? (metaRow[16] ?? '').trim() : '';

  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const slIdx = findExactIdx(headers, ['SL', 'Sl No', 'Sl. No.', 'SL No']);
  const itemCodeIdx = findExactIdx(headers, ['Itemcode', 'Item Code', 'Part Code', 'Part No']);
  const altCodeIdx = findIdx(headers, [
    'Alternator ItemCode',
    'Alternator Item Code',
    'Alternate ItemCode',
    'Alternate Item Code',
    'Alt ItemCode',
    'Alt Item Code',
    'Alt Code',
  ]);
  const descIdx = findIdx(headers, ['Discription', 'Description', 'Desc']);
  const mrpIdx = findExactIdx(headers, ['MRP', 'M.R.P.', 'MRP Price']);
  const typeIdx = findExactIdx(headers, ['Type', 'Part Type']);
  const flIdx = findExactIdx(headers, ['F/L', 'FL', 'F L', 'Fast/Local']);
  const qtyIdx = findExactIdx(headers, ['Qty', 'Quantity', 'Current Stock', 'Stock Qty', 'Stock']);
  const locationIdx = findIdx(headers, ['Location', 'Bin', 'Rack']);
  const o2Idx = findExactIdx(headers, ['O2', 'O 2']);
  const groupIdx = findExactIdx(headers, ['Group', 'Item Group', 'Part Group']);
  const catIdx = findExactIdx(headers, ['Cat', 'Category']);
  const modelIdx = findExactIdx(headers, ['Model', 'Vehicle Model']);
  const ptsIdx = findIdx(headers, ['PTS Offer Price', 'PTS Price', 'PTS Offer', 'PTS']);
  const otcIdx = findIdx(headers, [
    'Regular Offer Price (OTC)',
    'Regular Offer Price',
    'OTC Offer Price',
    'OTC Price',
    'OTC',
  ]);
  const obIdx = findExactIdx(headers, ['Ob', 'OB', 'Obs', 'Obsolete']);
  const spdStockIdx = findIdx(headers, ['SPD Stock', 'Ob SPD Stock', 'OB SPD']);
  const spdTrIdx = findIdx(headers, ['SPD TR', 'SPD Transit', 'TR']);
  const kpWhIdx = findIdx(headers, ['KP WH', 'KP Warehouse', 'KP']);

  const missingColumns: string[] = [];
  if (itemCodeIdx === -1) missingColumns.push('Itemcode');
  if (qtyIdx === -1) missingColumns.push('Qty');

  const byCode = new Map<string, CurrentStockEntry>();
  const entries: CurrentStockEntry[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const itemCode = itemCodeIdx !== -1 ? (r[itemCodeIdx] ?? '').trim() : '';
    const desc = descIdx !== -1 ? (r[descIdx] ?? '').trim() : '';
    if (!itemCode && !desc) continue;

    const normalizedCode = normalizeCode(itemCode);
    const qty = qtyIdx !== -1 ? parseNumber(r[qtyIdx] ?? '') : 0;
    const obVal = obIdx !== -1 ? (r[obIdx] ?? '').trim() : '';
    const spdStock = spdStockIdx !== -1 ? parseNumber(r[spdStockIdx] ?? '') : 0;
    const spdTr = spdTrIdx !== -1 ? parseNumber(r[spdTrIdx] ?? '') : 0;
    const kpWh = kpWhIdx !== -1 ? parseNumber(r[kpWhIdx] ?? '') : 0;
    const mrp = mrpIdx !== -1 ? parseNumber(r[mrpIdx] ?? '') : 0;
    const ptsOfferPrice = ptsIdx !== -1 ? parseNumber(r[ptsIdx] ?? '') : 0;
    const otcOfferPrice = otcIdx !== -1 ? parseNumber(r[otcIdx] ?? '') : 0;

    if (normalizedCode && byCode.has(normalizedCode)) {
      const existing = byCode.get(normalizedCode)!;
      existing.qty += qty;
      existing.spdStock += spdStock;
      existing.spdTr += spdTr;
      existing.kpWh += kpWh;
      existing.totalWarehouseStock = existing.spdStock + existing.spdTr + existing.kpWh;
      if (!existing.ob && obVal) existing.ob = obVal;
      if (!existing.mrp && mrp) existing.mrp = mrp;
      if (!existing.ptsOfferPrice && ptsOfferPrice) existing.ptsOfferPrice = ptsOfferPrice;
      if (!existing.otcOfferPrice && otcOfferPrice) existing.otcOfferPrice = otcOfferPrice;
      if (!existing.description && desc) existing.description = desc;
      continue;
    }

    const entry: CurrentStockEntry = {
      sl: slIdx !== -1 ? (r[slIdx] ?? '').trim() : String(i + 1),
      itemCode,
      normalizedCode,
      alternatorItemCode: altCodeIdx !== -1 ? (r[altCodeIdx] ?? '').trim() : '',
      description: desc,
      mrp,
      ptsOfferPrice,
      otcOfferPrice,
      type: typeIdx !== -1 ? (r[typeIdx] ?? '').trim() : '',
      fastLocal: flIdx !== -1 ? (r[flIdx] ?? '').trim() : '',
      qty,
      location: locationIdx !== -1 ? (r[locationIdx] ?? '').trim() : '',
      o2: o2Idx !== -1 ? (r[o2Idx] ?? '').trim() : '',
      group: groupIdx !== -1 ? (r[groupIdx] ?? '').trim() : '',
      cat: catIdx !== -1 ? (r[catIdx] ?? '').trim() : '',
      model: modelIdx !== -1 ? (r[modelIdx] ?? '').trim() : '',
      ob: obVal,
      spdStock,
      spdTr,
      kpWh,
      totalWarehouseStock: spdStock + spdTr + kpWh,
    };

    entries.push(entry);
    if (normalizedCode) {
      byCode.set(normalizedCode, entry);
    }
  }

  return {
    entries,
    byCode,
    stockUpdatedAt,
    warehouseUpdatedAt,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

const MONTH_SHORT = [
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

function parseIsoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function utcMsToIso(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const name = MONTH_SHORT[(m || 1) - 1] ?? monthKey;
  return `${name} ${String(y).slice(-2)}`;
}

function buildMonthKeysBetween(startIso: string, endIso: string): string[] {
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  const out: string[] = [];
  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 36) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return out;
}

function shiftMonthsIso(endIso: string, monthsBack: number): string {
  const [y, m, d] = endIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1 - monthsBack, d || 1));
  // Add 1 day so e.g. 12 months ending 2026-12-22 starts 2025-12-23
  dt.setUTCDate(dt.getUTCDate() + 1);
  return utcMsToIso(dt.getTime());
}

export function getWindowLabel(window: InventoryWindow): string {
  switch (window) {
    case '12m':
      return 'Last 12 Months';
    case '6m':
      return 'Last 6 Months';
    case '3m':
      return 'Last 3 Months';
    case '30d':
      return 'Last 30 Days';
    case 'all':
      return 'All Sheet Data';
  }
}

export function getPriceForSegment(
  part: { mrp: number; ptsOfferPrice: number; otcOfferPrice: number },
  segment: InventoryPriceSegment
): number {
  if (segment === 'pts') return part.ptsOfferPrice || part.mrp;
  if (segment === 'otc') return part.otcOfferPrice || part.mrp;
  return part.mrp || part.ptsOfferPrice || part.otcOfferPrice;
}

export function getPriceSegmentLabel(segment: InventoryPriceSegment): string {
  switch (segment) {
    case 'mrp':
      return 'MRP';
    case 'pts':
      return 'PTS Offer';
    case 'otc':
      return 'Regular OTC';
  }
}

export function getInventoryStatusLabel(status: InventoryStatus): string {
  switch (status) {
    case 'out_of_stock':
      return 'Out of Stock';
    case 'critical':
      return 'Critical';
    case 'reorder':
      return 'Reorder Now';
    case 'healthy':
      return 'Healthy';
    case 'slow':
      return 'Overstock / Slow';
    case 'dead':
      return 'Dead Stock';
    case 'no_movement':
      return 'No Movement';
  }
}

export function getInventoryStatusTone(status: InventoryStatus): string {
  switch (status) {
    case 'out_of_stock':
      return 'text-red-700 font-semibold';
    case 'critical':
      return 'text-red-700 font-medium';
    case 'reorder':
      return 'text-amber-800 font-medium';
    case 'healthy':
      return 'text-emerald-800 font-medium';
    case 'slow':
      return 'text-slate-600';
    case 'dead':
      return 'text-slate-500';
    case 'no_movement':
      return 'text-slate-400';
  }
}

export function classifyPurchaseType(raw: string): 'FP' | 'LP' | '' {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (s === 'fp' || s.includes('fp item') || s.startsWith('fp ') || s.includes('foreign')) {
    return 'FP';
  }
  if (s === 'lp' || s.includes('lp item') || s.startsWith('lp ') || s.includes('local')) {
    return 'LP';
  }
  return '';
}

function classifyFastLocalFallback(raw: string): 'FP' | 'LP' | '' {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (s === 'f' || s === 'fp' || s.includes('foreign')) return 'FP';
  if (s === 'l' || s === 'lp' || s.includes('local')) return 'LP';
  return '';
}

export function getFmsLabel(fms: FmsClass): string {
  switch (fms) {
    case 'F':
      return 'F · Fast';
    case 'M':
      return 'M · Medium';
    case 'S':
      return 'S · Slow';
    case 'N':
      return 'N · Non-Moving';
  }
}

export function getFmsTone(fms: FmsClass): string {
  switch (fms) {
    case 'F':
      return 'text-[#1e40af] font-semibold';
    case 'M':
      return 'text-slate-800 font-medium';
    case 'S':
      return 'text-amber-800 font-medium';
    case 'N':
      return 'text-slate-400';
  }
}

export function getAbcLabel(abc: AbcClass): string {
  switch (abc) {
    case 'A':
      return 'A · High Value';
    case 'B':
      return 'B · Mid Value';
    case 'C':
      return 'C · Low Value';
    case 'N':
      return '— · No Sales';
  }
}

export function getAbcTone(abc: AbcClass): string {
  switch (abc) {
    case 'A':
      return 'text-red-700 font-semibold';
    case 'B':
      return 'text-amber-800 font-medium';
    case 'C':
      return 'text-slate-700 font-medium';
    case 'N':
      return 'text-slate-400';
  }
}

export function getPurchaseTypeLabel(pt: InventoryPurchaseTypeFilter): string {
  if (pt === 'FP') return 'FP Items';
  if (pt === 'LP') return 'LP Items';
  return 'All Items (FP + LP)';
}

export function isLubricantGroup(rawGroup: string): boolean {
  const s = rawGroup.trim().toLowerCase();
  if (!s) return false;
  return s.includes('lubricant');
}

export function getItemScopeLabel(scope: InventoryItemScope): string {
  if (scope === 'lubricant') return 'Lubricants';
  if (scope === 'all') return 'All (Parts + Lubricants)';
  return 'Spare Parts';
}

export function formatCatOb(cat: string, ob: string): string {
  const c = cat.trim();
  const o = ob.trim();
  if (c && o) return `${c} · OB ${o}`;
  if (c) return c;
  if (o) return `OB ${o}`;
  return '-';
}

function getImportanceScore(p: Pick<InventoryPartAnalytics, 'fmsClass' | 'abcClass'>): number {
  const fmsWeight = p.fmsClass === 'F' ? 30 : p.fmsClass === 'M' ? 20 : p.fmsClass === 'S' ? 10 : 0;
  const abcWeight = p.abcClass === 'A' ? 9 : p.abcClass === 'B' ? 6 : p.abcClass === 'C' ? 3 : 0;
  return fmsWeight + abcWeight;
}

function getUrgencyRank(status: InventoryStatus): number {
  if (status === 'out_of_stock') return 3;
  if (status === 'critical') return 2;
  if (status === 'reorder') return 1;
  return 0;
}

function matchesItemScope(isLubricant: boolean, scope: InventoryItemScope): boolean {
  if (scope === 'lubricant') return isLubricant;
  if (scope === 'parts') return !isLubricant;
  return true;
}

export function formatCurrency(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  return Math.round(value).toLocaleString('en-US');
}

export function formatCompactCurrency(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 10_000_000) return `${(value / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `${(value / 100_000).toFixed(2)} L`;
  return Math.round(value).toLocaleString('en-US');
}

export function formatRate(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  if (value >= 10) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(2);
}

export function isStockTransferRow(raw: {
  issueType: string;
  purchaseType?: string;
}): boolean {
  const it = raw.issueType.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (it.includes('stock transfer') || it.includes('stock tr') || it === 'transfer') {
    return true;
  }
  const pt = (raw.purchaseType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (pt.includes('stock transfer')) {
    return true;
  }
  return false;
}

export function computeInventoryReport(
  currentStock: ParsedCurrentStock | null,
  parsedIssues: ParsedIssueReport | null,
  parsedOpenJobCards: ParsedOpenJobCards | null | undefined,
  settings: InventorySettings
): InventoryReport {
  let minIso: string | null = null;
  let maxIso: string | null = null;

  const rawIssues = parsedIssues?.rawRows ?? [];
  const everIssuedQtyByCode = new Map<string, number>();
  const issueGroupByCode = new Map<string, string>();
  const allKnownCodes = new Set<string>();

  if (currentStock) {
    for (const code of currentStock.byCode.keys()) allKnownCodes.add(code);
  }

  for (const r of rawIssues) {
    if (isStockTransferRow(r)) {
      if (r.normalizedCode) {
        allKnownCodes.add(r.normalizedCode);
        if (r.group && !issueGroupByCode.has(r.normalizedCode)) {
          issueGroupByCode.set(r.normalizedCode, r.group);
        }
      }
      continue;
    }
    if (r.normalizedCode) {
      allKnownCodes.add(r.normalizedCode);
      everIssuedQtyByCode.set(
        r.normalizedCode,
        (everIssuedQtyByCode.get(r.normalizedCode) ?? 0) + r.rawQty
      );
      if (r.group && !issueGroupByCode.has(r.normalizedCode)) {
        issueGroupByCode.set(r.normalizedCode, r.group);
      }
    }
    if (!r.isoDate) continue;
    if (!minIso || r.isoDate < minIso) minIso = r.isoDate;
    if (!maxIso || r.isoDate > maxIso) maxIso = r.isoDate;
  }

  // Determine Lubricants vs Parts count across the full dataset
  const isLubricantByCode = new Map<string, boolean>();
  let partsSkuCount = 0;
  let lubricantSkuCount = 0;
  for (const code of allKnownCodes) {
    const stockGroup = currentStock?.byCode.get(code)?.group ?? '';
    const issueGroup = issueGroupByCode.get(code) ?? '';
    const isLub = isLubricantGroup(stockGroup || issueGroup);
    isLubricantByCode.set(code, isLub);
    if (isLub) lubricantSkuCount += 1;
    else partsSkuCount += 1;
  }

  // For Lubricants, keep FP Items and LP Items combined automatically
  const effectivePurchaseType: InventoryPurchaseTypeFilter =
    settings.itemScope === 'lubricant' ? 'ALL' : settings.purchaseType;

  let windowStartIso: string | null = minIso;
  let windowEndIso: string | null = maxIso;

  if (maxIso) {
    if (settings.window === '12m') {
      const candidate = shiftMonthsIso(maxIso, 12);
      windowStartIso = minIso && candidate < minIso ? minIso : candidate;
    } else if (settings.window === '6m') {
      const candidate = shiftMonthsIso(maxIso, 6);
      windowStartIso = minIso && candidate < minIso ? minIso : candidate;
    } else if (settings.window === '3m') {
      const candidate = shiftMonthsIso(maxIso, 3);
      windowStartIso = minIso && candidate < minIso ? minIso : candidate;
    } else if (settings.window === '30d') {
      const candidate = utcMsToIso(parseIsoToUtcMs(maxIso) - 29 * 86400000);
      windowStartIso = minIso && candidate < minIso ? minIso : candidate;
    }
  }

  const actualDaysInSheet =
    minIso && maxIso
      ? Math.max(1, Math.round((parseIsoToUtcMs(maxIso) - parseIsoToUtcMs(minIso)) / 86400000) + 1)
      : 30;
  const actualMonthsInSheet = Math.max(1 / 30.4375, actualDaysInSheet / 30.4375);

  const daysInWindow =
    windowStartIso && windowEndIso
      ? Math.max(
          1,
          Math.round((parseIsoToUtcMs(windowEndIso) - parseIsoToUtcMs(windowStartIso)) / 86400000) +
            1
        )
      : 30;
  const monthsInWindow = Math.max(1 / 30.4375, daysInWindow / 30.4375);

  const monthKeys =
    windowStartIso && windowEndIso ? buildMonthKeysBetween(windowStartIso, windowEndIso) : [];

  const monthlyGlobal = new Map<
    string,
    { qty: number; amount: number; jobCards: Set<string> }
  >();
  for (const mk of monthKeys) {
    monthlyGlobal.set(mk, { qty: 0, amount: 0, jobCards: new Set() });
  }

  interface AggIssue {
    itemCode: string;
    description: string;
    model: string;
    group: string;
    qty: number;
    amount: number;
    lines: number;
    jobCards: Set<string>;
    lastIso: string | null;
    hasFp: boolean;
    hasLp: boolean;
    fpQty: number;
    lpQty: number;
    byMonth: Map<string, { qty: number; amount: number; jobCards: Set<string> }>;
  }

  const issueAggByCode = new Map<string, AggIssue>();
  let fpIssuedQty = 0;
  let lpIssuedQty = 0;
  let excludedTransferRows = 0;
  let excludedTransferQty = 0;

  for (const r of rawIssues) {
    if (!r.isoDate || !r.normalizedCode) continue;
    if (windowStartIso && r.isoDate < windowStartIso) continue;
    if (windowEndIso && r.isoDate > windowEndIso) continue;

    // Scope issues by Parts vs Lubricants first
    const isLub = isLubricantByCode.get(r.normalizedCode) ?? isLubricantGroup(r.group);
    if (!matchesItemScope(isLub, settings.itemScope)) continue;

    // Exclude Stock Transfers from Inventory demand, averages, FMS/ABC, and reorder calculations
    if (isStockTransferRow(r)) {
      excludedTransferRows += 1;
      excludedTransferQty += r.rawQty;
      continue;
    }

    const ptClass = classifyPurchaseType(r.purchaseType);
    if (ptClass === 'FP') fpIssuedQty += r.rawQty;
    if (ptClass === 'LP') lpIssuedQty += r.rawQty;

    // Filter Issue Report rows by effective Purchase Type filter (ALL for Lubricants)
    if (effectivePurchaseType === 'FP' && ptClass !== 'FP') continue;
    if (effectivePurchaseType === 'LP' && ptClass !== 'LP') continue;

    const mk = r.isoDate.slice(0, 7);
    const gm = monthlyGlobal.get(mk);
    if (gm) {
      gm.qty += r.rawQty;
      gm.amount += r.amount;
      if (r.normalizedJobCard) gm.jobCards.add(r.normalizedJobCard);
    }

    let agg = issueAggByCode.get(r.normalizedCode);
    if (!agg) {
      const jcModel =
        parsedOpenJobCards && r.normalizedJobCard
          ? parsedOpenJobCards.byJobCard.get(r.normalizedJobCard)?.model ?? ''
          : '';
      agg = {
        itemCode: r.itemCode,
        description: r.description,
        model: r.model || jcModel,
        group: r.group || '',
        qty: 0,
        amount: 0,
        lines: 0,
        jobCards: new Set(),
        lastIso: null,
        hasFp: false,
        hasLp: false,
        fpQty: 0,
        lpQty: 0,
        byMonth: new Map(),
      };
      issueAggByCode.set(r.normalizedCode, agg);
    }

    agg.qty += r.rawQty;
    agg.amount += r.amount;
    agg.lines += 1;
    if (ptClass === 'FP') {
      agg.hasFp = true;
      agg.fpQty += r.rawQty;
    } else if (ptClass === 'LP') {
      agg.hasLp = true;
      agg.lpQty += r.rawQty;
    }
    if (r.normalizedJobCard) agg.jobCards.add(r.normalizedJobCard);
    if (!agg.lastIso || r.isoDate > agg.lastIso) agg.lastIso = r.isoDate;
    if (!agg.model && r.model) agg.model = r.model;
    if (!agg.group && r.group) agg.group = r.group;

    let mm = agg.byMonth.get(mk);
    if (!mm) {
      mm = { qty: 0, amount: 0, jobCards: new Set() };
      agg.byMonth.set(mk, mm);
    }
    mm.qty += r.rawQty;
    mm.amount += r.amount;
    if (r.normalizedJobCard) mm.jobCards.add(r.normalizedJobCard);
  }

  // Build union of codes, scoped cleanly by itemScope AND effectivePurchaseType
  const allCodes = new Set<string>();
  if (currentStock) {
    for (const [code, stock] of currentStock.byCode.entries()) {
      const isLub = isLubricantByCode.get(code) ?? isLubricantGroup(stock.group);
      if (!matchesItemScope(isLub, settings.itemScope)) continue;

      if (effectivePurchaseType === 'ALL') {
        allCodes.add(code);
      } else {
        const agg = issueAggByCode.get(code);
        const flFallback = classifyFastLocalFallback(stock.fastLocal);
        if (agg || flFallback === effectivePurchaseType) {
          allCodes.add(code);
        }
      }
    }
  }
  for (const code of issueAggByCode.keys()) allCodes.add(code);

  const parts: InventoryPartAnalytics[] = [];
  const catMap = new Map<string, InventoryCategoryBreakdown>();
  const modelMap = new Map<string, InventoryCategoryBreakdown>();

  let activeSkus = 0;
  let outOfStockCount = 0;
  let criticalCount = 0;
  let reorderCount = 0;
  let healthyCount = 0;
  let slowCount = 0;
  let deadStockCount = 0;
  let neverIssuedInStockCount = 0;
  let neverIssuedInStockUnits = 0;
  let neverIssuedInStockValueMrp = 0;
  let neverIssuedInStockValuePts = 0;
  let neverIssuedInStockValueOtc = 0;
  let neverIssuedAllTimeCount = 0;
  let totalStockUnits = 0;
  let totalWarehouseUnits = 0;
  let totalAvgMonthlyUnits = 0;
  let totalAvgDailyUnits = 0;
  let totalIssuedUnits = 0;
  let totalStockValueMrp = 0;
  let totalStockValuePts = 0;
  let totalStockValueOtc = 0;
  let totalWarehouseValueMrp = 0;
  let totalWarehouseValuePts = 0;
  let totalWarehouseValueOtc = 0;
  let orderBudgetMrp = 0;
  let orderBudgetPts = 0;
  let orderBudgetOtc = 0;
  let skusToOrderCount = 0;
  let totalRecommendedOrderUnits = 0;
  let totalIssuedAmount = 0;

  for (const normCode of allCodes) {
    const stock = currentStock?.byCode.get(normCode);
    const agg = issueAggByCode.get(normCode);

    const currentQty = stock?.qty ?? 0;
    const ob = stock?.ob ?? '';
    const spdStock = stock?.spdStock ?? 0;
    const spdTr = stock?.spdTr ?? 0;
    const kpWh = stock?.kpWh ?? 0;
    const totalWarehouseStock = spdStock + spdTr + kpWh;
    const mrp = stock?.mrp ?? 0;
    const ptsOfferPrice = stock?.ptsOfferPrice ?? 0;
    const otcOfferPrice = stock?.otcOfferPrice ?? 0;

    const unitPriceActive = getPriceForSegment(
      { mrp, ptsOfferPrice, otcOfferPrice },
      settings.priceSegment
    );

    const issuedQtyInWindow = agg?.qty ?? 0;
    const consumptionValueActive =
      issuedQtyInWindow > 0
        ? unitPriceActive > 0
          ? issuedQtyInWindow * unitPriceActive
          : agg?.amount ?? 0
        : 0;

    const flFallback = stock ? classifyFastLocalFallback(stock.fastLocal) : '';
    let purchaseTypeLabel = '';
    if (agg?.hasFp && agg?.hasLp) purchaseTypeLabel = 'FP & LP';
    else if (agg?.hasFp) purchaseTypeLabel = 'FP Items';
    else if (agg?.hasLp) purchaseTypeLabel = 'LP Items';
    else if (flFallback === 'FP') purchaseTypeLabel = 'FP Items';
    else if (flFallback === 'LP') purchaseTypeLabel = 'LP Items';

    const avgDailyQty = issuedQtyInWindow > 0 ? issuedQtyInWindow / daysInWindow : 0;
    const avgMonthlyQty = issuedQtyInWindow > 0 ? issuedQtyInWindow / monthsInWindow : 0;
    const stockCoverDays =
      avgDailyQty > 0 ? Math.max(0, currentQty) / avgDailyQty : null;

    const reorderLevelQty = Math.ceil(avgDailyQty * settings.reorderCoverDays);
    const recommendedMonthlyStock = Math.ceil(avgMonthlyQty);
    const targetUnits = Math.ceil(avgMonthlyQty * settings.targetStockMonths);
    const recommendedOrderQty =
      issuedQtyInWindow > 0 ? Math.max(0, targetUnits - Math.max(0, currentQty)) : 0;

    let status: InventoryStatus = 'no_movement';
    if (issuedQtyInWindow > 0) {
      activeSkus += 1;
      if (currentQty <= 0) {
        status = 'out_of_stock';
        outOfStockCount += 1;
      } else if (stockCoverDays !== null && stockCoverDays <= Math.max(7, settings.reorderCoverDays * 0.5)) {
        status = 'critical';
        criticalCount += 1;
      } else if (stockCoverDays !== null && stockCoverDays <= settings.reorderCoverDays) {
        status = 'reorder';
        reorderCount += 1;
      } else if (stockCoverDays !== null && stockCoverDays > 180) {
        status = 'slow';
        slowCount += 1;
      } else {
        status = 'healthy';
        healthyCount += 1;
      }
    } else if (currentQty > 0) {
      status = 'dead';
      deadStockCount += 1;
    }

    const monthlySeries: InventoryMonthlyPoint[] = monthKeys.map((mk) => {
      const m = agg?.byMonth.get(mk);
      return {
        monthKey: mk,
        label: formatMonthLabel(mk),
        qty: m?.qty ?? 0,
        amount: m?.amount ?? 0,
        uniqueJobCards: m?.jobCards.size ?? 0,
      };
    });

    const catLabel = stock?.cat || stock?.type || 'Uncategorized';
    const modelLabel = stock?.model || agg?.model || 'General / Unspecified';
    const needsReorder =
      status === 'out_of_stock' || status === 'critical' || status === 'reorder';

    const catEntry = catMap.get(catLabel) ?? {
      name: catLabel,
      skuCount: 0,
      stockQty: 0,
      issuedQty: 0,
      reorderCount: 0,
    };
    catEntry.skuCount += 1;
    catEntry.stockQty += currentQty;
    catEntry.issuedQty += issuedQtyInWindow;
    if (needsReorder) catEntry.reorderCount += 1;
    catMap.set(catLabel, catEntry);

    const modelEntry = modelMap.get(modelLabel) ?? {
      name: modelLabel,
      skuCount: 0,
      stockQty: 0,
      issuedQty: 0,
      reorderCount: 0,
    };
    modelEntry.skuCount += 1;
    modelEntry.stockQty += currentQty;
    modelEntry.issuedQty += issuedQtyInWindow;
    if (needsReorder) modelEntry.reorderCount += 1;
    modelMap.set(modelLabel, modelEntry);

    totalStockUnits += currentQty;
    totalWarehouseUnits += totalWarehouseStock;
    totalAvgMonthlyUnits += avgMonthlyQty;
    totalAvgDailyUnits += avgDailyQty;
    totalIssuedUnits += issuedQtyInWindow;
    totalIssuedAmount += agg?.amount ?? 0;

    totalStockValueMrp += Math.max(0, currentQty) * mrp;
    totalStockValuePts += Math.max(0, currentQty) * (ptsOfferPrice || mrp);
    totalStockValueOtc += Math.max(0, currentQty) * (otcOfferPrice || mrp);

    totalWarehouseValueMrp += Math.max(0, totalWarehouseStock) * mrp;
    totalWarehouseValuePts += Math.max(0, totalWarehouseStock) * (ptsOfferPrice || mrp);
    totalWarehouseValueOtc += Math.max(0, totalWarehouseStock) * (otcOfferPrice || mrp);

    if (recommendedOrderQty > 0) {
      skusToOrderCount += 1;
      totalRecommendedOrderUnits += recommendedOrderQty;
      orderBudgetMrp += recommendedOrderQty * mrp;
      orderBudgetPts += recommendedOrderQty * (ptsOfferPrice || mrp);
      orderBudgetOtc += recommendedOrderQty * (otcOfferPrice || mrp);
    }

    const everIssuedQty = everIssuedQtyByCode.get(normCode) ?? 0;
    const hasEverIssued = everIssuedQty > 0;
    if (!hasEverIssued) {
      neverIssuedAllTimeCount += 1;
      if (currentQty > 0) {
        neverIssuedInStockCount += 1;
        neverIssuedInStockUnits += currentQty;
        neverIssuedInStockValueMrp += currentQty * mrp;
        neverIssuedInStockValuePts += currentQty * (ptsOfferPrice || mrp);
        neverIssuedInStockValueOtc += currentQty * (otcOfferPrice || mrp);
      }
    }

    const groupName = stock?.group || agg?.group || issueGroupByCode.get(normCode) || '';
    const isLubricant = isLubricantByCode.get(normCode) ?? isLubricantGroup(groupName);

    parts.push({
      normalizedCode: normCode,
      itemCode: stock?.itemCode || agg?.itemCode || normCode,
      alternatorItemCode: stock?.alternatorItemCode ?? '',
      description: stock?.description || agg?.description || '',
      model: stock?.model || agg?.model || '',
      type: stock?.type ?? '',
      fastLocal: stock?.fastLocal ?? '',
      group: groupName,
      cat: stock?.cat ?? '',
      location: stock?.location ?? '',
      o2: stock?.o2 ?? '',
      inStockSheet: Boolean(stock),
      isLubricant,
      purchaseTypeLabel,
      mrp,
      ptsOfferPrice,
      otcOfferPrice,
      currentQty,
      ob,
      spdStock,
      spdTr,
      kpWh,
      totalWarehouseStock,
      issuedQtyInWindow,
      issuedValueInWindow: agg?.amount ?? 0,
      consumptionValueActive,
      issueLinesInWindow: agg?.lines ?? 0,
      uniqueJobCardsInWindow: agg?.jobCards.size ?? 0,
      hasEverIssued,
      everIssuedQty,
      lastIssuedIso: agg?.lastIso ?? null,
      avgMonthlyQty,
      avgDailyQty,
      stockCoverDays,
      reorderLevelQty,
      recommendedMonthlyStock,
      recommendedOrderQty,
      status,
      fmsClass: 'N',
      abcClass: 'N',
      qtySharePct: 0,
      valueSharePct: 0,
      priorityTier: 4,
      priorityRank: 0,
      priorityReason: '',
      monthlySeries,
    });
  }

  // Compute FMS (Fast / Medium / Slow / Non-moving) by cumulative issued quantity share (70 / 20 / 10)
  const qtySorted = parts
    .filter((p) => p.issuedQtyInWindow > 0)
    .sort((a, b) => b.issuedQtyInWindow - a.issuedQtyInWindow);
  let cumQty = 0;
  for (let i = 0; i < qtySorted.length; i++) {
    const p = qtySorted[i];
    const pct = totalIssuedUnits > 0 ? (p.issuedQtyInWindow / totalIssuedUnits) * 100 : 0;
    p.qtySharePct = pct;
    const prevPct = totalIssuedUnits > 0 ? (cumQty / totalIssuedUnits) * 100 : 0;
    cumQty += p.issuedQtyInWindow;
    if (i === 0 || prevPct < 70) p.fmsClass = 'F';
    else if (prevPct < 90) p.fmsClass = 'M';
    else p.fmsClass = 'S';
  }

  // Compute ABC (High / Mid / Low consumption value) by cumulative value share (70 / 20 / 10)
  const totalConsumptionValue = parts.reduce((sum, p) => sum + p.consumptionValueActive, 0);
  const valSorted = parts
    .filter((p) => p.consumptionValueActive > 0)
    .sort((a, b) => b.consumptionValueActive - a.consumptionValueActive);
  let cumVal = 0;
  for (let i = 0; i < valSorted.length; i++) {
    const p = valSorted[i];
    const pct = totalConsumptionValue > 0 ? (p.consumptionValueActive / totalConsumptionValue) * 100 : 0;
    p.valueSharePct = pct;
    const prevPct = totalConsumptionValue > 0 ? (cumVal / totalConsumptionValue) * 100 : 0;
    cumVal += p.consumptionValueActive;
    if (i === 0 || prevPct < 70) p.abcClass = 'A';
    else if (prevPct < 90) p.abcClass = 'B';
    else p.abcClass = 'C';
  }

  // Build FMS, ABC, Purchase Type summaries and 4x4 FMS x ABC matrix
  const makeSummary = (key: string, label: string): InventoryClassSummary => ({
    key,
    label,
    skuCount: 0,
    issuedQty: 0,
    consumptionValue: 0,
    stockQty: 0,
    stockValue: 0,
    reorderCount: 0,
  });

  const fmsMap: Record<FmsClass, InventoryClassSummary> = {
    F: makeSummary('F', 'F · Fast Moving (Top 70% Qty)'),
    M: makeSummary('M', 'M · Medium Moving (Next 20% Qty)'),
    S: makeSummary('S', 'S · Slow Moving (Last 10% Qty)'),
    N: makeSummary('N', 'N · Non-Moving (0 Issued)'),
  };

  const abcMap: Record<AbcClass, InventoryClassSummary> = {
    A: makeSummary('A', 'A · High Value (Top 70% Value)'),
    B: makeSummary('B', 'B · Moderate Value (Next 20% Value)'),
    C: makeSummary('C', 'C · Low Value (Last 10% Value)'),
    N: makeSummary('N', 'No Sales Value'),
  };

  const ptMap: Record<string, InventoryClassSummary> = {
    'FP Items': makeSummary('FP', 'FP Items'),
    'LP Items': makeSummary('LP', 'LP Items'),
    'FP & LP': makeSummary('BOTH', 'FP & LP (Both)'),
    Unassigned: makeSummary('OTHER', 'Unassigned'),
  };

  const fmsAbcMatrix: Record<FmsClass, Record<AbcClass, number>> = {
    F: { A: 0, B: 0, C: 0, N: 0 },
    M: { A: 0, B: 0, C: 0, N: 0 },
    S: { A: 0, B: 0, C: 0, N: 0 },
    N: { A: 0, B: 0, C: 0, N: 0 },
  };

  const addToSummary = (target: InventoryClassSummary, p: InventoryPartAnalytics) => {
    const unitPrice = getPriceForSegment(p, settings.priceSegment);
    target.skuCount += 1;
    target.issuedQty += p.issuedQtyInWindow;
    target.consumptionValue += p.consumptionValueActive;
    target.stockQty += p.currentQty;
    target.stockValue += Math.max(0, p.currentQty) * unitPrice;
    if (p.status === 'out_of_stock' || p.status === 'critical' || p.status === 'reorder') {
      target.reorderCount += 1;
    }
  };

  for (const p of parts) {
    addToSummary(fmsMap[p.fmsClass], p);
    addToSummary(abcMap[p.abcClass], p);
    const ptKey = p.purchaseTypeLabel || 'Unassigned';
    if (!ptMap[ptKey]) ptMap[ptKey] = makeSummary(ptKey, ptKey);
    addToSummary(ptMap[ptKey], p);
    fmsAbcMatrix[p.fmsClass][p.abcClass] += 1;
  }

  // Assign Order Priority tier & reason (WH-backed urgent first; LP stock-out urgent first)
  for (const p of parts) {
    const needsReorder =
      p.status === 'out_of_stock' || p.status === 'critical' || p.status === 'reorder';
    const isLpItem =
      !p.isLubricant &&
      (p.purchaseTypeLabel === 'LP Items' || effectivePurchaseType === 'LP');

    if (needsReorder) {
      if (isLpItem) {
        if (p.status === 'out_of_stock') {
          p.priorityTier = 1;
          p.priorityReason = 'LP Stock Out';
        } else {
          p.priorityTier = 2;
          p.priorityReason = 'LP Urgent';
        }
      } else if (p.totalWarehouseStock > 0) {
        p.priorityTier = 1;
        p.priorityReason = 'WH Available';
      } else {
        p.priorityTier = 2;
        p.priorityReason = 'No WH Stock';
      }
    } else if (p.issuedQtyInWindow > 0) {
      p.priorityTier = 3;
      p.priorityReason = 'Active';
    } else {
      p.priorityTier = 4;
      p.priorityReason = p.currentQty > 0 ? 'Never Issued' : 'No Stock';
    }
  }

  // Default serial sort: Priority Tier → Importance (FMS+ABC) → Urgency → Days Left → Issued Qty
  parts.sort((a, b) => {
    if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
    const impDiff = getImportanceScore(b) - getImportanceScore(a);
    if (impDiff !== 0) return impDiff;
    const urgDiff = getUrgencyRank(b.status) - getUrgencyRank(a.status);
    if (urgDiff !== 0) return urgDiff;
    const aCover = a.stockCoverDays === null ? Number.MAX_SAFE_INTEGER : a.stockCoverDays;
    const bCover = b.stockCoverDays === null ? Number.MAX_SAFE_INTEGER : b.stockCoverDays;
    if (aCover !== bCover) return aCover - bCover;
    if (b.issuedQtyInWindow !== a.issuedQtyInWindow) {
      return b.issuedQtyInWindow - a.issuedQtyInWindow;
    }
    return a.itemCode.localeCompare(b.itemCode);
  });

  for (let i = 0; i < parts.length; i++) {
    parts[i].priorityRank = i + 1;
  }

  const monthlyTotals: InventoryMonthlyPoint[] = monthKeys.map((mk) => {
    const gm = monthlyGlobal.get(mk);
    return {
      monthKey: mk,
      label: formatMonthLabel(mk),
      qty: gm?.qty ?? 0,
      amount: gm?.amount ?? 0,
      uniqueJobCards: gm?.jobCards.size ?? 0,
    };
  });

  return {
    windowLabel: getWindowLabel(settings.window),
    effectivePurchaseType,
    windowStartIso,
    windowEndIso,
    daysInWindow,
    monthsInWindow,
    actualMonthsInSheet,
    stockUpdatedAt: currentStock?.stockUpdatedAt ?? '',
    warehouseUpdatedAt: currentStock?.warehouseUpdatedAt ?? '',
    parts,
    monthlyTotals,
    categoryBreakdown: Array.from(catMap.values()).sort((a, b) => b.issuedQty - a.issuedQty),
    modelBreakdown: Array.from(modelMap.values()).sort((a, b) => b.issuedQty - a.issuedQty),
    fmsSummary: [fmsMap.F, fmsMap.M, fmsMap.S, fmsMap.N],
    abcSummary: [abcMap.A, abcMap.B, abcMap.C, abcMap.N],
    purchaseTypeSummary: [ptMap['FP Items'], ptMap['LP Items'], ptMap['FP & LP'], ptMap.Unassigned].filter(
      (s) => s.skuCount > 0
    ),
    fmsAbcMatrix,
    kpis: {
      totalSkus: parts.length,
      partsSkuCount,
      lubricantSkuCount,
      activeSkus,
      outOfStockCount,
      criticalCount,
      reorderCount,
      totalAlertCount: outOfStockCount + criticalCount + reorderCount,
      healthyCount,
      slowCount,
      deadStockCount,
      neverIssuedInStockCount,
      neverIssuedInStockUnits,
      neverIssuedInStockValueMrp,
      neverIssuedInStockValuePts,
      neverIssuedInStockValueOtc,
      neverIssuedAllTimeCount,
      totalStockUnits,
      totalWarehouseUnits,
      totalAvgMonthlyUnits,
      totalAvgDailyUnits,
      totalIssuedUnits,
      totalStockValueMrp,
      totalStockValuePts,
      totalStockValueOtc,
      totalWarehouseValueMrp,
      totalWarehouseValuePts,
      totalWarehouseValueOtc,
      orderBudgetMrp,
      orderBudgetPts,
      orderBudgetOtc,
      skusToOrderCount,
      totalRecommendedOrderUnits,
      totalIssuedAmount,
      fpIssuedQty,
      lpIssuedQty,
      fCount: fmsMap.F.skuCount,
      mCount: fmsMap.M.skuCount,
      sCount: fmsMap.S.skuCount,
      aCount: abcMap.A.skuCount,
      bCount: abcMap.B.skuCount,
      cCount: abcMap.C.skuCount,
      excludedTransferRows,
      excludedTransferQty,
    },
  };
}

export function buildInventoryCsv(
  parts: InventoryPartAnalytics[],
  segment: InventoryPriceSegment,
  title: string,
  metaLine: string
): string {
  const priceLabel = getPriceSegmentLabel(segment);
  const lines: string[] = [
    escapeCsvCell(title),
    escapeCsvCell(metaLine),
    '',
    [
      'Priority #',
      'Priority Note',
      'Itemcode',
      'Alternator ItemCode',
      'Description',
      'Model',
      'Type',
      'F/L',
      'Group',
      'CAT / OB',
      'Purchase Type',
      'FMS Class',
      'ABC Class',
      'Location',
      'Status',
      'Ever Issued',
      'Current Qty',
      'Issued (Window)',
      'Qty Share %',
      'Value Share %',
      'Avg Daily Qty',
      'Avg Monthly Qty',
      'Days Cover Left',
      'Reorder Level Qty',
      'Suggested Order Qty',
      'SPD Stock',
      'SPD TR',
      'KP WH',
      'Total Warehouse Stock',
      'MRP',
      'PTS Offer Price',
      'Regular Offer Price (OTC)',
      `Active Price (${priceLabel})`,
      'Est Order Value',
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  for (const p of parts) {
    const unitPrice = getPriceForSegment(p, segment);
    lines.push(
      [
        p.priorityRank,
        p.priorityReason,
        p.itemCode,
        p.alternatorItemCode,
        p.description,
        p.model,
        p.type,
        p.fastLocal,
        p.group,
        formatCatOb(p.cat, p.ob),
        p.purchaseTypeLabel || '-',
        p.fmsClass,
        p.abcClass,
        p.location,
        getInventoryStatusLabel(p.status),
        p.hasEverIssued ? 'Yes' : 'Never Issued',
        p.currentQty,
        p.issuedQtyInWindow,
        p.qtySharePct.toFixed(2),
        p.valueSharePct.toFixed(2),
        p.avgDailyQty.toFixed(2),
        p.avgMonthlyQty.toFixed(2),
        p.stockCoverDays === null ? 'No sales' : Math.round(p.stockCoverDays),
        p.reorderLevelQty,
        p.recommendedOrderQty,
        p.spdStock,
        p.spdTr,
        p.kpWh,
        p.totalWarehouseStock,
        p.mrp,
        p.ptsOfferPrice,
        p.otcOfferPrice,
        unitPrice,
        Math.round(p.recommendedOrderQty * unitPrice),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}
