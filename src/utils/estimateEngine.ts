import type { HeaderMatchStatus, JobCardLookupEntry } from '../types';
import { normalizeCode, parseNumber, type ParsedIssueReport, type ParsedOpenJobCards } from './reportEngine';
import { isLubricantGroup, type ParsedCurrentStock } from './inventoryEngine';

export interface AlternativeCodeEntry {
  itemCode: string;
  normalizedCode: string;
  altCode: string;
  normalizedAltCode: string;
  description: string;
  group: string;
  type: string;
  fastLocal: string;
  ptsPrice: number; // Col Q (incl. VAT)
  offerPrice: number; // Col T (incl. VAT)
  mrp: number;
  activePriceInclVat: number;
  offerStatus: 'Offer' | 'No Offer';
  source: 'alternative_code' | 'current_stock' | 'manual';
  isLubricant: boolean;
  vatRate: number; // 0.15 or 0.075
  unitType: EstimateUnitType;
  itemGroup: EstimateItemGroup;
}

export interface ParsedAlternativeCode {
  entries: AlternativeCodeEntry[];
  byCode: Map<string, AlternativeCodeEntry>;
  headerStatus: HeaderMatchStatus;
}

export type EstimateUnitType = 'NOS' | 'Ltr' | 'SET';

export type EstimateItemGroup =
  | 'Engine Item'
  | 'Clutch & Gearbox Item'
  | 'Suspension Item'
  | 'Front & Rear Axle Item'
  | 'Electrical Item'
  | 'Brake System Item'
  | 'Propeller Shaft Item'
  | 'Steering Item'
  | 'Body Item'
  | 'Cooling System'
  | 'Fuel System'
  | 'Control & Accelerator System'
  | 'Other';

export const ESTIMATE_ITEM_GROUPS: EstimateItemGroup[] = [
  'Engine Item',
  'Clutch & Gearbox Item',
  'Suspension Item',
  'Front & Rear Axle Item',
  'Electrical Item',
  'Brake System Item',
  'Propeller Shaft Item',
  'Steering Item',
  'Body Item',
  'Cooling System',
  'Fuel System',
  'Control & Accelerator System',
  'Other',
];

export const ESTIMATE_UNIT_TYPES: EstimateUnitType[] = ['NOS', 'Ltr', 'SET'];

export interface EstimatePartLine {
  id: string;
  partNo: string;
  description: string;
  groupName: EstimateItemGroup;
  unitType: EstimateUnitType;
  offerStatus: 'Offer' | 'No Offer';
  qty: number;
  priceInclVat: number; // Active VAT-included price from sheet (or manual)
  ptsPriceInclVat: number;
  offerPriceInclVat: number;
  vatRate: number; // 0.15 (F-type / Lubricants) or 0.075 (L-type)
  discountPct: number; // Optional line discount %, default 0
  priceSource: 'alternative_code' | 'current_stock' | 'manual';
  isLubricant: boolean;
  rawType: string;
}

export interface ComputedEstimatePartLine extends EstimatePartLine {
  unitPriceWoVat: number;
  totalPriceWoVat: number;
  totalDisAmt: number;
  totalPriceAfterDis: number;
  totalVat: number;
  amountInclVat: number;
}

export interface EstimatePartGroupSummary {
  groupName: EstimateItemGroup;
  lines: (ComputedEstimatePartLine & { sl: number })[];
  qty: number;
  totalPriceWoVat: number;
  totalDisAmt: number;
  totalPriceAfterDis: number;
  totalVat: number;
  amountInclVat: number;
}

export interface EstimateLabourLine {
  id: string;
  description: string;
  price: number; // W/O VAT
  discountPct?: number;
}

export interface EstimateBranchInfo {
  companyTitle: string;
  branchLine: string;
  addressLine: string;
  mobileLine: string;
}

export interface EstimateSignatory {
  name: string;
  id: string;
  desig: string;
}

export interface EstimateVehicleInfo {
  vehRegNo: string;
  customerName: string;
  address: string;
  chassisNo: string;
  model: string;
  refNo: string;
  printDate: string;
}

export interface EstimateDraftState {
  branch: EstimateBranchInfo;
  vehicle: EstimateVehicleInfo;
  parts: EstimatePartLine[];
  labour: EstimateLabourLine[];
  remarks: string;
  signatory: EstimateSignatory;
}

export const DEFAULT_BRANCH_INFO: EstimateBranchInfo = {
  companyTitle: 'Nitol Motors Limited(Service)',
  branchLine: 'Brance Name: PTS-A (Panchagarh)',
  addressLine: 'Singpara, Panchagar Sadar, Panchagar',
  mobileLine: 'MOBILE: 01999099610',
};

export function stripBranchPrefix(raw: string): string {
  return raw.replace(/^\s*branc[eh]\s*name\s*:\s*/i, '').trim();
}

export function formatBranchPrintLine(raw: string): string {
  const val = stripBranchPrefix(raw || DEFAULT_BRANCH_INFO.branchLine);
  return val ? `Brance Name: ${val}` : DEFAULT_BRANCH_INFO.branchLine;
}

export function stripMobilePrefix(raw: string): string {
  return raw.replace(/^\s*mobile\s*:\s*/i, '').trim();
}

export function formatMobilePrintLine(raw: string): string {
  const val = stripMobilePrefix(raw || DEFAULT_BRANCH_INFO.mobileLine);
  return val ? `MOBILE: ${val}` : DEFAULT_BRANCH_INFO.mobileLine;
}

export const DEFAULT_TERMS: string[] = [
  'Quotation Validity: 07(Seven) days from the date of quotation issue.',
  'Delivery Condition: Vehicle should be collected immediately after the repair. Vehicle will be shifted to nearest stock yard if not collected.',
  'VAT: Quoted price including VAT & We will provide 6.3 Mushok with bill.',
  'Payment: Payment should be made during delivery of vehicle by cash or PO/DD/Online deposit/MICR should be given for any.',
  'Advance: 50% advance payment should be made for major work.',
  '* If required any unforeseen work to complete the job extra amount will be charged.',
  'We trust you will confirm your order and give us an opportunity to serve you to the best of our capability.',
];

const ESTIMATE_DRAFT_KEY = 'nitol_estimate_draft_v1';
const ESTIMATE_BRANCH_KEY = 'nitol_estimate_branch_v1';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function generateEstimateRef(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `Quat./Panchagarh/${yyyy}${mm}${dd}-${hh}${min}`;
}

export function sanitizeRefFilename(refNo: string): string {
  const trimmed = refNo.trim();
  if (!trimmed) return `Estimate-${formatEstimatePrintDate().replace(/[^a-zA-Z0-9-]+/g, '-')}`;
  return trimmed
    .replace(/[\/\\:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function formatEstimatePrintDate(date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mmm = SHORT_MONTHS[date.getMonth()] ?? 'Jan';
  const yyyy = date.getFullYear();
  let hours = date.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}-${mmm}-${yyyy} ${String(hours).padStart(2, '0')}:${min} ${ampm}`;
}

export function loadSavedBranchInfo(): EstimateBranchInfo {
  try {
    const raw = localStorage.getItem(ESTIMATE_BRANCH_KEY);
    if (!raw) return DEFAULT_BRANCH_INFO;
    const parsed = JSON.parse(raw) as Partial<EstimateBranchInfo>;
    return {
      companyTitle: parsed.companyTitle?.trim() ? parsed.companyTitle : DEFAULT_BRANCH_INFO.companyTitle,
      branchLine: parsed.branchLine?.trim() ? parsed.branchLine : DEFAULT_BRANCH_INFO.branchLine,
      addressLine: parsed.addressLine?.trim() ? parsed.addressLine : DEFAULT_BRANCH_INFO.addressLine,
      mobileLine: parsed.mobileLine?.trim() ? parsed.mobileLine : DEFAULT_BRANCH_INFO.mobileLine,
    };
  } catch {
    return DEFAULT_BRANCH_INFO;
  }
}

export function saveBranchInfo(branch: EstimateBranchInfo): void {
  try {
    localStorage.setItem(ESTIMATE_BRANCH_KEY, JSON.stringify(branch));
  } catch {
    // ignore storage quota errors
  }
}

export function createEmptyDraft(): EstimateDraftState {
  const now = new Date();
  return {
    branch: loadSavedBranchInfo(),
    vehicle: {
      vehRegNo: '',
      customerName: '',
      address: '',
      chassisNo: '',
      model: '',
      refNo: generateEstimateRef(now),
      printDate: formatEstimatePrintDate(now),
    },
    parts: [],
    labour: [],
    remarks: '',
    signatory: {
      name: '',
      id: '',
      desig: '',
    },
  };
}

export function loadEstimateDraft(): EstimateDraftState {
  const fallback = createEmptyDraft();
  try {
    const raw = localStorage.getItem(ESTIMATE_DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<EstimateDraftState>;
    return {
      branch: {
        ...fallback.branch,
        ...(parsed.branch ?? {}),
      },
      vehicle: {
        ...fallback.vehicle,
        ...(parsed.vehicle ?? {}),
        refNo: parsed.vehicle?.refNo || fallback.vehicle.refNo,
        printDate: parsed.vehicle?.printDate || fallback.vehicle.printDate,
      },
      parts: Array.isArray(parsed.parts) ? parsed.parts : [],
      labour: Array.isArray(parsed.labour) ? parsed.labour : [],
      remarks: typeof parsed.remarks === 'string' ? parsed.remarks : '',
      signatory: {
        name: parsed.signatory?.name ?? '',
        id: parsed.signatory?.id ?? '',
        desig: parsed.signatory?.desig ?? '',
      },
    };
  } catch {
    return fallback;
  }
}

export function saveEstimateDraft(draft: EstimateDraftState): void {
  try {
    localStorage.setItem(ESTIMATE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findHeaderIdx(headers: string[], aliases: string[], exactFirst = true): number {
  const normalized = headers.map(normalizeHeader);
  if (exactFirst) {
    for (const alias of aliases) {
      const target = normalizeHeader(alias);
      const idx = normalized.indexOf(target);
      if (idx !== -1) return idx;
    }
  }
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const idx = normalized.findIndex((h) => h.includes(target));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Classifies Tata Motors part code into Estimate group using the 2-digit group code.
 * Standard Tata 12-digit format: XXXX GG XXXXXX (positions 5 & 6, 0-based slice 4..6).
 */
export function classifyEstimateItemGroup(itemCode: string): EstimateItemGroup {
  const clean = itemCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length < 6) return 'Other';
  const groupStr = clean.slice(4, 6);
  if (!/^\d{2}$/.test(groupStr)) return 'Other';
  const num = Number.parseInt(groupStr, 10);

  if (num >= 0 && num <= 24) return 'Engine Item';
  if (num >= 25 && num <= 26) return 'Clutch & Gearbox Item';
  if (num >= 29 && num <= 30) return 'Control & Accelerator System';
  if (num >= 31 && num <= 32) return 'Suspension Item';
  if (num >= 33 && num <= 35) return 'Front & Rear Axle Item';
  if (num === 41) return 'Propeller Shaft Item';
  if (num === 42) return 'Brake System Item';
  if (num === 46) return 'Steering Item';
  if (num === 47) return 'Fuel System';
  if (num >= 49 && num <= 50) return 'Cooling System';
  if (num === 54) return 'Electrical Item';
  if (num >= 60 && num <= 62) return 'Body Item';
  return 'Other';
}

export function detectIsLubricant(itemCode: string, group: string, description: string): boolean {
  if (isLubricantGroup(group)) return true;
  const code = itemCode.trim().toUpperCase();
  const desc = description.trim().toLowerCase();
  if (code.startsWith('TMGO')) return true;
  if (code.startsWith('MAK') && !desc.includes('filter')) return true;
  if (
    !desc.includes('filter') &&
    !desc.includes('pump') &&
    !desc.includes('pipe') &&
    !desc.includes('seal') &&
    !desc.includes('gasket') &&
    !desc.includes('cap') &&
    !desc.includes('cooler') &&
    !desc.includes('sensor') &&
    !desc.includes('switch') &&
    !desc.includes('gauge') &&
    !desc.includes('pan') &&
    !desc.includes('sump') &&
    !desc.includes('dipstick') &&
    !desc.includes('hose') &&
    !desc.includes('tank') &&
    (desc.includes('engine oil') ||
      desc.includes('gear oil') ||
      desc.includes('hydraulic oil') ||
      desc.includes('brake oil') ||
      desc.includes('steering oil') ||
      desc.includes('differential oil') ||
      desc.includes('lubricant') ||
      desc.includes('coolant') ||
      desc.includes('grease') ||
      desc.includes('15w40') ||
      desc.includes('80w90') ||
      desc.includes('85w140'))
  ) {
    return true;
  }
  return false;
}

/**
 * Unit Type Rules:
 * 1. Codes starting with TMGO -> NOS (even though TMGO is lubricant)
 * 2. Description containing standalone word "set" -> SET
 * 3. Lubricants -> Ltr
 * 4. All others -> NOS
 */
export function detectEstimateUnitType(
  itemCode: string,
  description: string,
  isLubricant: boolean
): EstimateUnitType {
  const code = itemCode.trim().toUpperCase();
  if (code.startsWith('TMGO')) return 'NOS';
  if (/\bset\b/i.test(description)) return 'SET';
  if (isLubricant) return 'Ltr';
  return 'NOS';
}

/**
 * VAT Rate Rules (price from sheet is VAT-included):
 * - Lubricants (both F-type and L-type): 15%
 * - F-type (FP / Foreign): 15%
 * - L-type (LP / Local): 7.5%
 * - Default fallback: 15%
 */
export function detectEstimateVatRate(
  typeRaw: string,
  fastLocalRaw: string,
  isLubricant: boolean
): number {
  if (isLubricant) return 0.15;
  const fl = fastLocalRaw.trim().toUpperCase();
  const t = typeRaw.trim().toUpperCase();
  if (fl === 'L' || fl.startsWith('LP') || fl.includes('LOCAL')) return 0.075;
  if (fl === 'F' || fl.startsWith('FP') || fl.includes('FOREIGN')) return 0.15;
  if (t.includes('LP') || t.includes('LOCAL') || t === 'L') return 0.075;
  if (t.includes('FP') || t.includes('FOREIGN') || t === 'F') return 0.15;
  return 0.15;
}

export function getVatLabel(vatRate: number): string {
  return Math.abs(vatRate - 0.075) < 0.001 ? '7.5% (L)' : '15% (F/Lub)';
}

function parsePriceCell(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return 0;
  const num = parseNumber(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Parses the "Alternative Code" sheet tab.
 * Respects exact column positions requested by user:
 * - Column Q (index 16): PTS Price (VAT included)
 * - Column T (index 19): Offer Price (VAT included)
 * If Offer Price > 0 -> uses Offer Price and sets offerStatus = 'Offer'.
 * Else if PTS Price > 0 -> uses PTS Price and sets offerStatus = 'No Offer'.
 */
export function parseAlternativeCodeTab(
  rows: string[][],
  tabName: string,
  currentStock?: ParsedCurrentStock | null,
  parsedIssues?: ParsedIssueReport | null
): ParsedAlternativeCode {
  if (rows.length === 0) {
    return {
      entries: [],
      byCode: new Map(),
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Item Code', 'Col Q (PTS Price)', 'Col T (Offer Price)'],
      },
    };
  }

  // Scan first 6 rows for the header row
  let headerIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(rows.length, 6);
  for (let i = 0; i < scanLimit; i++) {
    const cells = (rows[i] || []).map(normalizeHeader);
    let score = 0;
    for (const token of [
      'itemcode',
      'item code',
      'part no',
      'part code',
      'description',
      'discription',
      'pts',
      'offer',
      'mrp',
      'group',
      'f l',
      'alt',
    ]) {
      if (cells.some((c) => c === token || c.includes(token))) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const itemCodeIdx = findHeaderIdx(headers, [
    'Itemcode',
    'Item Code',
    'Part No',
    'Part Code',
    'Material Code',
    'Material',
  ]);
  const altCodeIdx = findHeaderIdx(headers, [
    'Alternator ItemCode',
    'Alternative Code',
    'Alternative ItemCode',
    'Alternate Code',
    'Alternate Item Code',
    'Alt ItemCode',
    'Alt Item Code',
    'Alt Code',
  ]);
  const descIdx = findHeaderIdx(headers, [
    'Description',
    'Discription',
    'Desc',
    'Part Name',
    'Item Name',
  ]);
  const groupIdx = findHeaderIdx(headers, ['Group', 'Item Group', 'Part Group']);
  const typeIdx = findHeaderIdx(headers, ['Type', 'Purchase Type', 'Part Type']);
  const flIdx = findHeaderIdx(headers, ['F/L', 'FL', 'F L', 'Fast/Local', 'FP/LP']);
  const mrpIdx = findHeaderIdx(headers, ['MRP', 'M.R.P.', 'MRP Price']);
  const ptsFallbackIdx = findHeaderIdx(headers, [
    'PTS Price',
    'PTS Offer Price',
    'PTS Offer',
    'PTS',
  ]);
  const offerFallbackIdx = findHeaderIdx(headers, [
    'Offer Price',
    'Regular Offer Price (OTC)',
    'Regular Offer Price',
    'Special Offer',
    'Offer',
  ]);

  // Exact column indices requested: Col Q = 16, Col T = 19
  const COL_Q_IDX = 16;
  const COL_T_IDX = 19;

  // Build quick Issue Report group lookup for lubricant fallback
  const issueGroupByCode = new Map<string, string>();
  const issueTypeByCode = new Map<string, string>();
  if (parsedIssues) {
    for (const row of parsedIssues.rawRows) {
      if (!row.normalizedCode) continue;
      if (row.group && !issueGroupByCode.has(row.normalizedCode)) {
        issueGroupByCode.set(row.normalizedCode, row.group);
      }
      if (row.purchaseType && !issueTypeByCode.has(row.normalizedCode)) {
        issueTypeByCode.set(row.normalizedCode, row.purchaseType);
      }
    }
  }

  const entries: AlternativeCodeEntry[] = [];
  const byCode = new Map<string, AlternativeCodeEntry>();

  const resolvedItemCol = itemCodeIdx !== -1 ? itemCodeIdx : 1; // fallback col B

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const itemCode = (r[resolvedItemCol] ?? '').trim();
    const altCode = altCodeIdx !== -1 && altCodeIdx !== resolvedItemCol ? (r[altCodeIdx] ?? '').trim() : '';
    const descRaw = descIdx !== -1 ? (r[descIdx] ?? '').trim() : '';

    if (!itemCode && !altCode && !descRaw) continue;
    // Skip summary/blank rows that have no valid code
    const normalizedCode = normalizeCode(itemCode);
    const normalizedAltCode = normalizeCode(altCode);
    if (!normalizedCode && !normalizedAltCode) continue;

    // Prioritize exact Col Q (index 16) for PTS Price and Col T (index 19) for Offer Price
    let ptsPrice = r.length > COL_Q_IDX ? parsePriceCell(r[COL_Q_IDX]) : 0;
    if (ptsPrice <= 0 && ptsFallbackIdx !== -1 && ptsFallbackIdx !== COL_Q_IDX && ptsFallbackIdx !== COL_T_IDX) {
      ptsPrice = parsePriceCell(r[ptsFallbackIdx]);
    }

    let offerPrice = r.length > COL_T_IDX ? parsePriceCell(r[COL_T_IDX]) : 0;
    if (
      offerPrice <= 0 &&
      offerFallbackIdx !== -1 &&
      offerFallbackIdx !== COL_T_IDX &&
      offerFallbackIdx !== COL_Q_IDX
    ) {
      // Only use fallback if column header is clearly an offer column (not PTS)
      const fbHeader = normalizeHeader(headers[offerFallbackIdx] ?? '');
      if (fbHeader.includes('offer') && !fbHeader.includes('pts')) {
        offerPrice = parsePriceCell(r[offerFallbackIdx]);
      }
    }

    const mrp = mrpIdx !== -1 ? parsePriceCell(r[mrpIdx]) : 0;

    // Cross-enrich missing metadata from Current Stock & Issue Report
    const stockMatch =
      (normalizedCode && currentStock?.byCode.get(normalizedCode)) ||
      (normalizedAltCode && currentStock?.byCode.get(normalizedAltCode)) ||
      null;

    const description = descRaw || stockMatch?.description || '';
    const group =
      (groupIdx !== -1 ? (r[groupIdx] ?? '').trim() : '') ||
      stockMatch?.group ||
      issueGroupByCode.get(normalizedCode) ||
      '';
    const type =
      (typeIdx !== -1 ? (r[typeIdx] ?? '').trim() : '') ||
      stockMatch?.type ||
      issueTypeByCode.get(normalizedCode) ||
      '';
    const fastLocal =
      (flIdx !== -1 ? (r[flIdx] ?? '').trim() : '') || stockMatch?.fastLocal || '';

    const activePriceInclVat = offerPrice > 0 ? offerPrice : ptsPrice > 0 ? ptsPrice : mrp;
    const offerStatus: 'Offer' | 'No Offer' = offerPrice > 0 ? 'Offer' : 'No Offer';

    const effectiveCode = itemCode || altCode;
    const isLubricant = detectIsLubricant(effectiveCode, group, description);
    const vatRate = detectEstimateVatRate(type, fastLocal, isLubricant);
    const unitType = detectEstimateUnitType(effectiveCode, description, isLubricant);
    const itemGroup = classifyEstimateItemGroup(effectiveCode);

    const entry: AlternativeCodeEntry = {
      itemCode: effectiveCode,
      normalizedCode: normalizedCode || normalizedAltCode,
      altCode,
      normalizedAltCode,
      description,
      group,
      type,
      fastLocal,
      ptsPrice,
      offerPrice,
      mrp,
      activePriceInclVat,
      offerStatus,
      source: 'alternative_code',
      isLubricant,
      vatRate,
      unitType,
      itemGroup,
    };

    entries.push(entry);
    if (normalizedCode && !byCode.has(normalizedCode)) {
      byCode.set(normalizedCode, entry);
    }
    if (normalizedAltCode && !byCode.has(normalizedAltCode)) {
      byCode.set(normalizedAltCode, entry);
    }
  }

  const missingColumns: string[] = [];
  if (itemCodeIdx === -1) missingColumns.push('Item Code');
  if (headers.length <= COL_Q_IDX) missingColumns.push('Col Q (PTS Price)');
  if (headers.length <= COL_T_IDX) missingColumns.push('Col T (Offer Price)');

  return {
    entries,
    byCode,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

/**
 * Builds a unified lookup list prioritizing Alternative Code tab (Col Q / Col T),
 * then enriching with Current Stock items not present in Alternative Code.
 */
export function buildEstimateCatalog(
  altCode: ParsedAlternativeCode | null,
  currentStock: ParsedCurrentStock | null,
  parsedIssues: ParsedIssueReport | null
): { entries: AlternativeCodeEntry[]; byCode: Map<string, AlternativeCodeEntry> } {
  const byCode = new Map<string, AlternativeCodeEntry>();
  const entries: AlternativeCodeEntry[] = [];

  if (altCode) {
    for (const e of altCode.entries) {
      entries.push(e);
      if (e.normalizedCode && !byCode.has(e.normalizedCode)) {
        byCode.set(e.normalizedCode, e);
      }
      if (e.normalizedAltCode && !byCode.has(e.normalizedAltCode)) {
        byCode.set(e.normalizedAltCode, e);
      }
    }
  }

  const issueGroupByCode = new Map<string, string>();
  if (parsedIssues) {
    for (const row of parsedIssues.rawRows) {
      if (row.normalizedCode && row.group && !issueGroupByCode.has(row.normalizedCode)) {
        issueGroupByCode.set(row.normalizedCode, row.group);
      }
    }
  }

  if (currentStock) {
    for (const s of currentStock.entries) {
      if (!s.normalizedCode || byCode.has(s.normalizedCode)) continue;
      const altNorm = normalizeCode(s.alternatorItemCode);
      if (altNorm && byCode.has(altNorm)) continue;

      const group = s.group || issueGroupByCode.get(s.normalizedCode) || '';
      const isLubricant = detectIsLubricant(s.itemCode, group, s.description);
      const vatRate = detectEstimateVatRate(s.type, s.fastLocal, isLubricant);
      const unitType = detectEstimateUnitType(s.itemCode, s.description, isLubricant);
      const itemGroup = classifyEstimateItemGroup(s.itemCode);
      const ptsPrice = s.ptsOfferPrice || s.mrp || 0;

      const fallbackEntry: AlternativeCodeEntry = {
        itemCode: s.itemCode,
        normalizedCode: s.normalizedCode,
        altCode: s.alternatorItemCode,
        normalizedAltCode: altNorm,
        description: s.description,
        group,
        type: s.type,
        fastLocal: s.fastLocal,
        ptsPrice,
        offerPrice: 0,
        mrp: s.mrp,
        activePriceInclVat: ptsPrice,
        offerStatus: 'No Offer',
        source: 'current_stock',
        isLubricant,
        vatRate,
        unitType,
        itemGroup,
      };

      entries.push(fallbackEntry);
      byCode.set(s.normalizedCode, fallbackEntry);
      if (altNorm && !byCode.has(altNorm)) {
        byCode.set(altNorm, fallbackEntry);
      }
    }
  }

  return { entries, byCode };
}

export function buildVehicleLookupList(
  parsedOpenJobCards: ParsedOpenJobCards | null
): JobCardLookupEntry[] {
  if (!parsedOpenJobCards) return [];
  const byVehicleKey = new Map<string, JobCardLookupEntry>();

  for (const jc of parsedOpenJobCards.entries) {
    const reg = jc.vehRegNo.trim();
    const chassis = (jc.chassisNo ?? '').trim();
    if (!reg && !chassis) continue;

    const regKey = reg ? `R:${reg.toUpperCase().replace(/[^A-Z0-9]+/g, '')}` : '';
    const chKey = chassis ? `C:${chassis.toUpperCase().replace(/[^A-Z0-9]+/g, '')}` : '';
    const key = regKey || chKey;
    if (!key) continue;

    const existing = byVehicleKey.get(key);
    if (!existing) {
      byVehicleKey.set(key, jc);
      continue;
    }

    // Prefer the latest job card date while backfilling missing fields
    const existingIso = existing.isoDate ?? '';
    const currIso = jc.isoDate ?? '';
    if (currIso > existingIso) {
      byVehicleKey.set(key, {
        ...jc,
        vehRegNo: jc.vehRegNo || existing.vehRegNo,
        customerName: jc.customerName || existing.customerName,
        chassisNo: jc.chassisNo || existing.chassisNo,
        model: jc.model || existing.model,
      });
    } else if (currIso === existingIso) {
      byVehicleKey.set(key, {
        ...existing,
        vehRegNo: existing.vehRegNo || jc.vehRegNo,
        customerName: existing.customerName || jc.customerName,
        chassisNo: existing.chassisNo || jc.chassisNo,
        model: existing.model || jc.model,
      });
    }
  }

  return Array.from(byVehicleKey.values()).sort((a, b) =>
    (b.isoDate ?? '').localeCompare(a.isoDate ?? '')
  );
}

export interface ComputedEstimateTotals {
  groupedParts: EstimatePartGroupSummary[];
  allComputedParts: ComputedEstimatePartLine[];
  totalPartsQty: number;
  partsWoVat: number;
  partsDisAmt: number;
  partsAfterDis: number;
  partsVat: number;
  partsInclVat: number;
  labourTotal: number;
  labourVat: number;
  labourInclVat: number;
  grandTotalWoVat: number;
  grandTotalDiscount: number;
  finalQuotationAmt: number;
  inWords: string;
}

export function computeEstimateTotals(
  parts: EstimatePartLine[],
  labour: EstimateLabourLine[]
): ComputedEstimateTotals {
  const allComputedParts: ComputedEstimatePartLine[] = parts.map((line) => {
    const qty = Number.isFinite(line.qty) && line.qty > 0 ? line.qty : 0;
    const vatRate = line.vatRate > 0 ? line.vatRate : 0.15;
    const priceInclVat =
      Number.isFinite(line.priceInclVat) && line.priceInclVat > 0 ? line.priceInclVat : 0;
    const disPct =
      Number.isFinite(line.discountPct) && line.discountPct > 0
        ? Math.min(100, line.discountPct)
        : 0;

    const unitPriceWoVat = priceInclVat / (1 + vatRate);
    const totalPriceWoVat = unitPriceWoVat * qty;
    const totalDisAmt = totalPriceWoVat * (disPct / 100);
    const totalPriceAfterDis = totalPriceWoVat - totalDisAmt;
    const totalVat = totalPriceAfterDis * vatRate;
    const amountInclVat = totalPriceAfterDis + totalVat;

    return {
      ...line,
      qty,
      discountPct: disPct,
      unitPriceWoVat,
      totalPriceWoVat,
      totalDisAmt,
      totalPriceAfterDis,
      totalVat,
      amountInclVat,
    };
  });

  // Group preserving first-seen order (or natural group ordering)
  const groupOrder: EstimateItemGroup[] = [];
  const groupMap = new Map<EstimateItemGroup, ComputedEstimatePartLine[]>();

  for (const part of allComputedParts) {
    if (!groupMap.has(part.groupName)) {
      groupMap.set(part.groupName, []);
      groupOrder.push(part.groupName);
    }
    groupMap.get(part.groupName)!.push(part);
  }

  let slCounter = 1;
  const groupedParts: EstimatePartGroupSummary[] = groupOrder.map((groupName) => {
    const rawLines = groupMap.get(groupName) ?? [];
    const lines = rawLines.map((l) => ({ ...l, sl: slCounter++ }));
    return {
      groupName,
      lines,
      qty: lines.reduce((s, l) => s + l.qty, 0),
      totalPriceWoVat: lines.reduce((s, l) => s + l.totalPriceWoVat, 0),
      totalDisAmt: lines.reduce((s, l) => s + l.totalDisAmt, 0),
      totalPriceAfterDis: lines.reduce((s, l) => s + l.totalPriceAfterDis, 0),
      totalVat: lines.reduce((s, l) => s + l.totalVat, 0),
      amountInclVat: lines.reduce((s, l) => s + l.amountInclVat, 0),
    };
  });

  const totalPartsQty = allComputedParts.reduce((s, l) => s + l.qty, 0);
  const partsWoVat = allComputedParts.reduce((s, l) => s + l.totalPriceWoVat, 0);
  const partsDisAmt = allComputedParts.reduce((s, l) => s + l.totalDisAmt, 0);
  const partsAfterDis = allComputedParts.reduce((s, l) => s + l.totalPriceAfterDis, 0);
  const partsVat = allComputedParts.reduce((s, l) => s + l.totalVat, 0);
  const partsInclVat = allComputedParts.reduce((s, l) => s + l.amountInclVat, 0);

  const labourTotal = labour.reduce(
    (s, l) => s + (Number.isFinite(l.price) && l.price > 0 ? l.price : 0),
    0
  );
  const labourVat = labourTotal * 0.1; // 10% Labour VAT
  const labourInclVat = labourTotal + labourVat;

  const grandTotalWoVat = partsWoVat + labourTotal;
  const grandTotalDiscount = partsDisAmt;
  const finalQuotationAmt = partsInclVat + labourInclVat;

  return {
    groupedParts,
    allComputedParts,
    totalPartsQty,
    partsWoVat,
    partsDisAmt,
    partsAfterDis,
    partsVat,
    partsInclVat,
    labourTotal,
    labourVat,
    labourInclVat,
    grandTotalWoVat,
    grandTotalDiscount,
    finalQuotationAmt,
    inWords: numberToTakaWords(Math.round(finalQuotationAmt)),
  };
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
  return `${ONES[h]} Hundred ${twoDigitsToWords(rem)}`;
}

/**
 * Converts a rounded integer Taka amount to Bangladeshi/South Asian English words.
 * Example: 37597 -> "Thirty Seven Thousand Five Hundred Ninety Seven Taka Only"
 */
export function numberToTakaWords(amount: number): string {
  const n = Math.floor(Math.max(0, Number.isFinite(amount) ? amount : 0));
  if (n === 0) return 'Zero Taka Only';

  const parts: string[] = [];
  let rem = n;

  const crore = Math.floor(rem / 10_000_000);
  if (crore > 0) {
    parts.push(`${threeDigitsToWords(crore)} Crore`);
    rem %= 10_000_000;
  }

  const lakh = Math.floor(rem / 100_000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    rem %= 100_000;
  }

  const thousand = Math.floor(rem / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    rem %= 1000;
  }

  if (rem > 0) {
    parts.push(threeDigitsToWords(rem));
  }

  return `${parts.join(' ').trim()} Taka Only`;
}

export function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

export function fmtDec2(n: number): string {
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtSmartDis(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '0';
  return Math.abs(n - Math.round(n)) < 0.005 ? String(Math.round(n)) : n.toFixed(2);
}

export function fmtSmartQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.abs(n - Math.round(n)) < 0.001 ? String(Math.round(n)) : Number(n.toFixed(2)).toString();
}
