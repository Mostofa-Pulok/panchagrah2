import type { HeaderMatchStatus } from '../types';
import {
  normalizeCode,
  parseNumber,
  parseSheetDate,
  toIsoDate,
  type ParsedIssueReport,
} from './reportEngine';
import { classifyPurchaseType, type ParsedCurrentStock } from './inventoryEngine';

export type GrvPurchaseTypeFilter = 'FP' | 'LP' | 'ALL';

export type GrvSourceCategory = 'warehouse' | 'service_center' | 'supplier' | 'local_vendor';

export interface GrvSourceInfo {
  category: GrvSourceCategory;
  categoryLabel: string;
  sourceName: string; // e.g. 'SPD', 'SPD TR', 'CSD', 'CHEMLUBE LIMITED', or local vendor name
  refLabel: string;   // 'Job Card No' | 'Doc Ref' | 'Bill/Challan'
  refNo: string;      // empty if N/A or blank
  hasRef: boolean;
  raw: string;
}

function cleanRefValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase().replace(/[\s._/-]+/g, '');
  if (lower === 'na' || lower === 'nil' || lower === 'none' || lower === 'null' || lower === '') {
    return '';
  }
  return trimmed;
}

/**
 * Classifies Column C ("DC No") into:
 * - Warehouses: SPD / NML SPD, SPDTR / NML SPD TR, KPWH, WHCntr, Standard WH, BOSCH WH  (after '-' = Job Card No)
 * - Service Center: CSD / NML CSD                                                        (after '-' = Job Card No)
 * - Supplier: CHEMLUBE LIMITED                                                           (remainder = Document Ref)
 * - Local Vendor (LP): anything else                                                     (before '-' = Vendor, after '-' = Bill/Challan No; N/A or blank = no number)
 */
export function parseGrvSource(rawDcNo: string): GrvSourceInfo {
  const raw = (rawDcNo ?? '').trim();
  if (!raw) {
    return {
      category: 'local_vendor',
      categoryLabel: 'Local Vendor (LP)',
      sourceName: 'Unknown Vendor',
      refLabel: 'Bill/Challan',
      refNo: '',
      hasRef: false,
      raw: '',
    };
  }

  // 1. Supplier: CHEMLUBE LIMITED
  const chemlubeMatch = raw.match(/^(chemlube\s*(?:limited|ltd\.?)?)\s*(?:[-–—:]\s*)?(.*)$/i);
  if (chemlubeMatch) {
    const refNo = cleanRefValue(chemlubeMatch[2] ?? '');
    return {
      category: 'supplier',
      categoryLabel: 'Supplier',
      sourceName: 'CHEMLUBE LIMITED',
      refLabel: 'Doc Ref',
      refNo,
      hasRef: Boolean(refNo),
      raw,
    };
  }

  // 2. Service Center & Warehouses (check longer/more-specific prefixes first!)
  const unitRules: {
    regex: RegExp;
    sourceName: string;
    category: 'warehouse' | 'service_center';
  }[] = [
    {
      regex: /^(?:nml[\s_-]*)?spd[\s_-]*tr(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'SPD TR',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?spd(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'SPD',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?kp[\s_-]*wh(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'KPWH',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?wh[\s_-]*cntr(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'WHCntr',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?standard[\s_-]*wh(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'Standard WH',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?pcbu[\s_-]*tr[\s_-]*wh(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'PCBU-TR WH',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?bosch[\s_-]*wh(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'BOSCH WH',
      category: 'warehouse',
    },
    {
      regex: /^(?:nml[\s_-]*)?csd(?=\s*[-–—:/]|$|\s+\d)\s*[-–—:/]?\s*(.*)$/i,
      sourceName: 'CSD',
      category: 'service_center',
    },
  ];

  for (const rule of unitRules) {
    const match = raw.match(rule.regex);
    if (match) {
      const refNo = cleanRefValue(match[1] ?? '');
      return {
        category: rule.category,
        categoryLabel: rule.category === 'service_center' ? 'Service Center' : 'Warehouse',
        sourceName: rule.sourceName,
        refLabel: 'Job Card No',
        refNo,
        hasRef: Boolean(refNo),
        raw,
      };
    }
  }

  // 3. Local Vendor (LP): "<Vendor Name> - <Bill / Challan No>"
  const dashIdx = raw.indexOf('-');
  if (dashIdx !== -1) {
    const vendorName = raw.slice(0, dashIdx).trim() || 'Unknown Vendor';
    const refNo = cleanRefValue(raw.slice(dashIdx + 1));
    return {
      category: 'local_vendor',
      categoryLabel: 'Local Vendor (LP)',
      sourceName: vendorName,
      refLabel: 'Bill/Challan',
      refNo,
      hasRef: Boolean(refNo),
      raw,
    };
  }

  return {
    category: 'local_vendor',
    categoryLabel: 'Local Vendor (LP)',
    sourceName: raw,
    refLabel: 'Bill/Challan',
    refNo: '',
    hasRef: false,
    raw,
  };
}

export interface RawGrvLine {
  id: string;
  grvNo: string;
  rawDate: string;
  isoDate: string | null;
  dcNo: string;
  itemCode: string;
  normalizedCode: string;
  description: string;
  qty: number;
  salesPrice: number;
  purchasePrice: number;
  totalAmt: number;
  rowOrder: number;
}

export interface GrvBlockTotals {
  sheetTotalQty: number | null;
  sheetTotalAmt: number | null;
  itemCount: number;
}

export interface ParsedGrvReceipt {
  rows: RawGrvLine[];
  blockTotals: Record<string, GrvBlockTotals>;
  totalGrvBlocks: number;
  skippedTotalRows: number;
  headerStatus: HeaderMatchStatus;
}

export interface GrvItemEnriched extends RawGrvLine {
  linePurchaseTotal: number;
  lineSalesTotal: number;
  currentStock: number | null;
  location: string;
  inCurrentStock: boolean;
  purchaseType: 'FP' | 'LP' | 'BOTH' | '';
  purchaseTypeLabel: string;
  fastLocal: string;
}

export interface GrvDocument {
  grvNo: string;
  isoDate: string | null;
  rawDate: string;
  dcNo: string;
  source: GrvSourceInfo;
  items: GrvItemEnriched[];
  totalQty: number;
  totalPurchaseAmt: number;
  totalSalesAmt: number;
  sheetTotalQty: number | null;
  sheetTotalAmt: number | null;
  sheetItemCount: number;
  fpItemCount: number;
  lpItemCount: number;
  latestOrder: number;
}

export interface GrvReport {
  documents: GrvDocument[];
  totalGrvs: number;
  totalLineItems: number;
  totalQty: number;
  totalPurchaseAmt: number;
  totalSalesAmt: number;
  matchedInStockCount: number;
  fpTotalLines: number;
  lpTotalLines: number;
  unclassifiedLines: number;
  dcNos: string[];
  sourceNames: { name: string; category: GrvSourceCategory; count: number }[];
  sourceCounts: {
    all: number;
    warehouse: number;
    service_center: number;
    supplier: number;
    local_vendor: number;
  };
  minIsoDate: string | null;
  maxIsoDate: string | null;
}

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isGrvTotalRow(colA: string, colD: string, colE: string): boolean {
  const a = colA.trim().toLowerCase().replace(/\s+/g, ' ');
  if (
    a.startsWith('grv total') ||
    a === 'total' ||
    a === 'total:' ||
    a.includes('total amount') ||
    a.includes('sub total') ||
    a.includes('subtotal') ||
    a.includes('grand total')
  ) {
    return true;
  }
  // Edge case: "GRV Total:" placed in description when item code is blank
  if (!a && !colD.trim()) {
    const e = colE.trim().toLowerCase().replace(/\s+/g, ' ');
    if (e.startsWith('grv total') || e === 'total:' || e.startsWith('grand total')) {
      return true;
    }
  }
  return false;
}

function isRepeatedHeaderRow(colA: string, colD: string): boolean {
  const a = normalizeHeader(colA);
  const d = normalizeHeader(colD);
  return (a === 'grv no' || a === 'grv number') && (d === 'item code' || d === 'itemcode');
}

function detectHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 8);
  for (let i = 0; i < limit; i++) {
    const cells = (rows[i] || []).map(normalizeHeader);
    const hasGrv = cells.some((c) => c.includes('grv'));
    const hasItem = cells.some(
      (c) => c.includes('item code') || c.includes('itemcode') || c.includes('description')
    );
    const hasQty = cells.some((c) => c.includes('qty') || c.includes('quantity'));
    if (hasGrv && (hasItem || hasQty)) {
      return i;
    }
  }
  return 0;
}

function findColumnIdx(headers: string[], aliases: string[], fallbackIdx: number): number {
  const norm = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const exact = norm.indexOf(target);
    if (exact !== -1) return exact;
  }
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const partial = norm.findIndex((h) => h && h.includes(target));
    if (partial !== -1) return partial;
  }
  return fallbackIdx;
}

interface PendingRow {
  rawGrvNo: string;
  rawDate: string;
  rawDcNo: string;
  itemCode: string;
  description: string;
  qty: number;
  salesPrice: number;
  purchasePrice: number;
  sheetTotal: number;
  hasSheetTotal: boolean;
  rowOrder: number;
}

/**
 * Parses GRV_Receipt_Data using the exact block pattern:
 * - Each GRV block starts at the row containing its GRV No (Col A), GRV Date (Col B), DC No (Col C).
 * - Continuation item rows have blank Col A/B/C and belong to the same GRV block (expanded forward like Image 2).
 * - Each block closes when a "GRV Total:" row is reached (Col F = block QTY sum, Col I = block Total price).
 *
 * Column layout (with header detection + positional defaults):
 * A = GRV No | B = GRV Date | C = DC No | D = Item Code | E = Description
 * F = QTY    | G = Sales Price | H = Pur. Price | I = Total
 */
export function parseGrvReceiptTab(rows: string[][], tabName: string): ParsedGrvReceipt {
  if (!rows || rows.length === 0) {
    return {
      rows: [],
      blockTotals: {},
      totalGrvBlocks: 0,
      skippedTotalRows: 0,
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['GRV No', 'GRV Date', 'DC No', 'Item Code', 'QTY'],
      },
    };
  }

  const headerIdx = detectHeaderRow(rows);
  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const grvNoIdx = findColumnIdx(headers, ['grv no', 'grv number', 'grv#', 'grv'], 0);
  const dateIdx = findColumnIdx(headers, ['grv date', 'receipt date', 'date'], 1);
  const dcNoIdx = findColumnIdx(
    headers,
    ['dc no', 'dc number', 'challan no', 'challan', 'supplier name', 'supplier'],
    2
  );
  const itemCodeIdx = findColumnIdx(headers, ['item code', 'itemcode', 'part code', 'part no'], 3);
  const descIdx = findColumnIdx(
    headers,
    ['description', 'discription', 'item name', 'item description', 'part name'],
    4
  );
  const qtyIdx = findColumnIdx(headers, ['qty', 'item qty', 'quantity', 'received qty'], 5);
  const salesPriceIdx = findColumnIdx(
    headers,
    ['sales price', 'sale price', 'selling price', 'mrp'],
    6
  );
  const purchasePriceIdx = findColumnIdx(
    headers,
    ['pur price', 'pur. price', 'purchase price', 'cost price', 'unit cost', 'cost'],
    7
  );
  const totalIdx = findColumnIdx(headers, ['total', 'total price', 'amount', 'net total'], 8);

  const missingColumns: string[] = [];
  if (headers.length < 4) missingColumns.push('Expected A–I columns');

  const parsedRows: RawGrvLine[] = [];
  const blockTotals: Record<string, GrvBlockTotals> = {};
  let skippedTotalRows = 0;
  let totalGrvBlocks = 0;
  let pendingBlock: PendingRow[] = [];

  const flushBlock = (totalQtyCell: string, totalAmtCell: string) => {
    if (pendingBlock.length === 0) return;

    // Resolve the GRV number, date, and DC No from the row above "GRV Total:" that has them
    let blockGrvNo = '';
    let blockRawDate = '';
    let blockDcNo = '';

    for (const p of pendingBlock) {
      if (!blockGrvNo && p.rawGrvNo) blockGrvNo = p.rawGrvNo;
      if (!blockRawDate && p.rawDate) blockRawDate = p.rawDate;
      if (!blockDcNo && p.rawDcNo) blockDcNo = p.rawDcNo;
    }

    if (!blockGrvNo) {
      totalGrvBlocks += 1;
      blockGrvNo = String(totalGrvBlocks);
    } else {
      totalGrvBlocks += 1;
    }

    const parsedDate = blockRawDate ? parseSheetDate(blockRawDate) : null;
    const blockIsoDate = parsedDate ? toIsoDate(parsedDate) : null;

    // Fill every item row in this block with the resolved GRV No, Date, and DC No (Image 2 pattern)
    let activeGrvNo = blockGrvNo;
    let activeRawDate = blockRawDate;
    let activeIsoDate = blockIsoDate;
    let activeDcNo = blockDcNo;

    for (const p of pendingBlock) {
      if (p.rawGrvNo) activeGrvNo = p.rawGrvNo;
      if (p.rawDate) {
        activeRawDate = p.rawDate;
        const d = parseSheetDate(p.rawDate);
        activeIsoDate = d ? toIsoDate(d) : activeIsoDate;
      }
      if (p.rawDcNo) activeDcNo = p.rawDcNo;

      const computedTotal = p.qty * p.purchasePrice;
      const totalAmt = p.hasSheetTotal && p.sheetTotal !== 0 ? p.sheetTotal : computedTotal;

      parsedRows.push({
        id: `${activeGrvNo}__${p.itemCode}__${p.rowOrder}`,
        grvNo: activeGrvNo,
        rawDate: activeRawDate,
        isoDate: activeIsoDate,
        dcNo: activeDcNo,
        itemCode: p.itemCode,
        normalizedCode: normalizeCode(p.itemCode),
        description: p.description,
        qty: p.qty,
        salesPrice: p.salesPrice,
        purchasePrice: p.purchasePrice,
        totalAmt,
        rowOrder: p.rowOrder,
      });
    }

    const hasQtyTotal = totalQtyCell.trim() !== '';
    const hasAmtTotal = totalAmtCell.trim() !== '';
    const existing = blockTotals[blockGrvNo];
    const parsedQtyTotal = hasQtyTotal ? parseNumber(totalQtyCell) : null;
    const parsedAmtTotal = hasAmtTotal ? parseNumber(totalAmtCell) : null;

    blockTotals[blockGrvNo] = {
      sheetTotalQty:
        parsedQtyTotal !== null
          ? (existing?.sheetTotalQty ?? 0) + parsedQtyTotal
          : (existing?.sheetTotalQty ?? null),
      sheetTotalAmt:
        parsedAmtTotal !== null
          ? (existing?.sheetTotalAmt ?? 0) + parsedAmtTotal
          : (existing?.sheetTotalAmt ?? null),
      itemCount: (existing?.itemCount ?? 0) + pendingBlock.length,
    };

    pendingBlock = [];
  };

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const rawGrvNo = (r[grvNoIdx] ?? '').trim();
    const rawDate = (r[dateIdx] ?? '').trim();
    const rawDcNo = (r[dcNoIdx] ?? '').trim();
    const itemCode = (r[itemCodeIdx] ?? '').trim();
    const description = (r[descIdx] ?? '').trim();
    const qtyRaw = (r[qtyIdx] ?? '').trim();
    const salesRaw = (r[salesPriceIdx] ?? '').trim();
    const purRaw = (r[purchasePriceIdx] ?? '').trim();
    const totalRaw = (r[totalIdx] ?? '').trim();

    if (
      !rawGrvNo &&
      !rawDate &&
      !rawDcNo &&
      !itemCode &&
      !description &&
      !qtyRaw &&
      !totalRaw
    ) {
      continue;
    }

    if (isRepeatedHeaderRow(rawGrvNo, itemCode)) {
      continue;
    }

    if (isGrvTotalRow(rawGrvNo, itemCode, description)) {
      skippedTotalRows += 1;
      flushBlock(qtyRaw, totalRaw);
      continue;
    }

    // If a new GRV No starts while an earlier block didn't have a "GRV Total:" row, flush the old block first
    if (
      rawGrvNo &&
      pendingBlock.length > 0 &&
      pendingBlock.some((p) => p.rawGrvNo && p.rawGrvNo !== rawGrvNo)
    ) {
      flushBlock('', '');
    }

    if (!itemCode && !description) {
      continue;
    }

    pendingBlock.push({
      rawGrvNo,
      rawDate,
      rawDcNo,
      itemCode,
      description,
      qty: parseNumber(qtyRaw),
      salesPrice: parseNumber(salesRaw),
      purchasePrice: parseNumber(purRaw),
      sheetTotal: parseNumber(totalRaw),
      hasSheetTotal: totalRaw !== '',
      rowOrder: i,
    });
  }

  // Flush final block if the sheet doesn't end with a "GRV Total:" row
  if (pendingBlock.length > 0) {
    flushBlock('', '');
  }

  return {
    rows: parsedRows,
    blockTotals,
    totalGrvBlocks,
    skippedTotalRows,
    headerStatus: {
      tabName,
      headers,
      rowCount: parsedRows.length,
      missingColumns,
    },
  };
}

function classifyFastLocal(raw: string): 'FP' | 'LP' | '' {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (s === 'f' || s === 'fp' || s.includes('foreign')) return 'FP';
  if (s === 'l' || s === 'lp' || s.includes('local')) return 'LP';
  return '';
}

function naturalGrvCompareDesc(a: string, b: string): number {
  const numsA = a.match(/\d+/g);
  const numsB = b.match(/\d+/g);
  if (numsA && numsB) {
    const lastA = Number.parseInt(numsA[numsA.length - 1], 10);
    const lastB = Number.parseInt(numsB[numsB.length - 1], 10);
    if (Number.isFinite(lastA) && Number.isFinite(lastB) && lastA !== lastB) {
      return lastB - lastA;
    }
  }
  return b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });
}

export function buildGrvReport(
  parsedGrv: ParsedGrvReceipt | null,
  currentStock: ParsedCurrentStock | null,
  parsedIssues: ParsedIssueReport | null,
  purchaseTypeFilter: GrvPurchaseTypeFilter
): GrvReport {
  if (!parsedGrv || parsedGrv.rows.length === 0) {
    return {
      documents: [],
      totalGrvs: 0,
      totalLineItems: 0,
      totalQty: 0,
      totalPurchaseAmt: 0,
      totalSalesAmt: 0,
      matchedInStockCount: 0,
      fpTotalLines: 0,
      lpTotalLines: 0,
      unclassifiedLines: 0,
      dcNos: [],
      sourceNames: [],
      sourceCounts: { all: 0, warehouse: 0, service_center: 0, supplier: 0, local_vendor: 0 },
      minIsoDate: null,
      maxIsoDate: null,
    };
  }

  // Build purchase type lookup from Issue Report (same source of truth as Inventory tab)
  const issuePtMap = new Map<string, { hasFp: boolean; hasLp: boolean }>();
  if (parsedIssues) {
    for (const row of parsedIssues.rawRows) {
      if (!row.normalizedCode) continue;
      const pt = classifyPurchaseType(row.purchaseType);
      if (!pt) continue;
      const agg = issuePtMap.get(row.normalizedCode) ?? { hasFp: false, hasLp: false };
      if (pt === 'FP') agg.hasFp = true;
      if (pt === 'LP') agg.hasLp = true;
      issuePtMap.set(row.normalizedCode, agg);
    }
  }

  let fpTotalLines = 0;
  let lpTotalLines = 0;
  let unclassifiedLines = 0;
  let minIsoDate: string | null = null;
  let maxIsoDate: string | null = null;

  const docMap = new Map<string, GrvDocument>();
  const dcSet = new Set<string>();

  for (const raw of parsedGrv.rows) {
    if (raw.isoDate) {
      if (!minIsoDate || raw.isoDate < minIsoDate) minIsoDate = raw.isoDate;
      if (!maxIsoDate || raw.isoDate > maxIsoDate) maxIsoDate = raw.isoDate;
    }

    const stockEntry = raw.normalizedCode ? currentStock?.byCode.get(raw.normalizedCode) : undefined;
    const issuePt = raw.normalizedCode ? issuePtMap.get(raw.normalizedCode) : undefined;
    const flFallback = stockEntry ? classifyFastLocal(stockEntry.fastLocal) : '';
    const stockTypePt = stockEntry ? classifyPurchaseType(stockEntry.type) : '';

    let purchaseType: 'FP' | 'LP' | 'BOTH' | '' = '';
    let purchaseTypeLabel = '';

    const hasFp = Boolean(issuePt?.hasFp) || flFallback === 'FP' || stockTypePt === 'FP';
    const hasLp = Boolean(issuePt?.hasLp) || flFallback === 'LP' || stockTypePt === 'LP';

    if (issuePt?.hasFp && issuePt?.hasLp) {
      purchaseType = 'BOTH';
      purchaseTypeLabel = 'FP & LP';
      fpTotalLines += 1;
      lpTotalLines += 1;
    } else if (issuePt?.hasFp) {
      purchaseType = 'FP';
      purchaseTypeLabel = 'FP';
      fpTotalLines += 1;
    } else if (issuePt?.hasLp) {
      purchaseType = 'LP';
      purchaseTypeLabel = 'LP';
      lpTotalLines += 1;
    } else if (hasFp && !hasLp) {
      purchaseType = 'FP';
      purchaseTypeLabel = 'FP';
      fpTotalLines += 1;
    } else if (hasLp && !hasFp) {
      purchaseType = 'LP';
      purchaseTypeLabel = 'LP';
      lpTotalLines += 1;
    } else {
      unclassifiedLines += 1;
    }

    if (purchaseTypeFilter === 'FP') {
      if (purchaseType !== 'FP' && purchaseType !== 'BOTH') continue;
    } else if (purchaseTypeFilter === 'LP') {
      if (purchaseType !== 'LP' && purchaseType !== 'BOTH') continue;
    }

    const enriched: GrvItemEnriched = {
      ...raw,
      linePurchaseTotal: raw.totalAmt,
      lineSalesTotal: raw.qty * raw.salesPrice,
      currentStock: stockEntry ? stockEntry.qty : null,
      location: stockEntry ? stockEntry.location.trim() : '',
      inCurrentStock: Boolean(stockEntry),
      purchaseType,
      purchaseTypeLabel,
      fastLocal: stockEntry?.fastLocal ?? '',
    };

    if (raw.dcNo) dcSet.add(raw.dcNo);

    const blockMeta = parsedGrv.blockTotals[raw.grvNo];

    let doc = docMap.get(raw.grvNo);
    if (!doc) {
      doc = {
        grvNo: raw.grvNo,
        isoDate: raw.isoDate,
        rawDate: raw.rawDate,
        dcNo: raw.dcNo,
        source: parseGrvSource(raw.dcNo),
        items: [],
        totalQty: 0,
        totalPurchaseAmt: 0,
        totalSalesAmt: 0,
        sheetTotalQty: blockMeta?.sheetTotalQty ?? null,
        sheetTotalAmt: blockMeta?.sheetTotalAmt ?? null,
        sheetItemCount: blockMeta?.itemCount ?? 0,
        fpItemCount: 0,
        lpItemCount: 0,
        latestOrder: raw.rowOrder,
      };
      docMap.set(raw.grvNo, doc);
    }

    if (!doc.isoDate && raw.isoDate) {
      doc.isoDate = raw.isoDate;
      doc.rawDate = raw.rawDate;
    }
    if (!doc.dcNo && raw.dcNo) {
      doc.dcNo = raw.dcNo;
      doc.source = parseGrvSource(raw.dcNo);
    }
    if (raw.rowOrder > doc.latestOrder) {
      doc.latestOrder = raw.rowOrder;
    }

    doc.items.push(enriched);
    doc.totalQty += enriched.qty;
    doc.totalPurchaseAmt += enriched.linePurchaseTotal;
    doc.totalSalesAmt += enriched.lineSalesTotal;
    if (purchaseType === 'FP' || purchaseType === 'BOTH') doc.fpItemCount += 1;
    if (purchaseType === 'LP' || purchaseType === 'BOTH') doc.lpItemCount += 1;
  }

  // Sort strictly NEWEST FIRST so the very first GRV (#1) is always at the bottom
  const documents = Array.from(docMap.values()).sort((a, b) => {
    if (a.isoDate && b.isoDate && a.isoDate !== b.isoDate) {
      return b.isoDate.localeCompare(a.isoDate);
    }
    if (a.isoDate && !b.isoDate) return -1;
    if (!a.isoDate && b.isoDate) return 1;
    const grvCmp = naturalGrvCompareDesc(a.grvNo, b.grvNo);
    if (grvCmp !== 0) return grvCmp;
    return b.latestOrder - a.latestOrder;
  });

  // Use sheet's exact "GRV Total:" values when viewing ALL items
  let totalLineItems = 0;
  let totalQty = 0;
  let totalPurchaseAmt = 0;
  let totalSalesAmt = 0;
  let matchedInStockCount = 0;

  const sourceCounts = {
    all: documents.length,
    warehouse: 0,
    service_center: 0,
    supplier: 0,
    local_vendor: 0,
  };
  const sourceAgg = new Map<string, { name: string; category: GrvSourceCategory; count: number }>();

  for (const doc of documents) {
    sourceCounts[doc.source.category] += 1;
    const aggKey = `${doc.source.category}::${doc.source.sourceName}`;
    const existingAgg = sourceAgg.get(aggKey);
    if (existingAgg) {
      existingAgg.count += 1;
    } else {
      sourceAgg.set(aggKey, {
        name: doc.source.sourceName,
        category: doc.source.category,
        count: 1,
      });
    }

    totalLineItems += doc.items.length;
    const docQty =
      purchaseTypeFilter === 'ALL' && doc.sheetTotalQty !== null ? doc.sheetTotalQty : doc.totalQty;
    const docPurchase =
      purchaseTypeFilter === 'ALL' && doc.sheetTotalAmt !== null
        ? doc.sheetTotalAmt
        : doc.totalPurchaseAmt;
    totalQty += docQty;
    totalPurchaseAmt += docPurchase;
    totalSalesAmt += doc.totalSalesAmt;
    for (const item of doc.items) {
      if (item.inCurrentStock) matchedInStockCount += 1;
    }
  }

  const categoryOrder: Record<GrvSourceCategory, number> = {
    warehouse: 0,
    service_center: 1,
    supplier: 2,
    local_vendor: 3,
  };
  const sourceNames = Array.from(sourceAgg.values()).sort(
    (a, b) =>
      categoryOrder[a.category] - categoryOrder[b.category] ||
      b.count - a.count ||
      a.name.localeCompare(b.name)
  );

  return {
    documents,
    totalGrvs: documents.length,
    totalLineItems,
    totalQty,
    totalPurchaseAmt,
    totalSalesAmt,
    matchedInStockCount,
    fpTotalLines,
    lpTotalLines,
    unclassifiedLines,
    dcNos: Array.from(dcSet).sort((a, b) => a.localeCompare(b)),
    sourceNames,
    sourceCounts,
    minIsoDate,
    maxIsoDate,
  };
}
