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
  ptsPrice: number; // Col Q (Alt Code) or Col E (Branch Stock), incl. VAT
  offerPrice: number; // Col T (Alt Code) or Col M (Branch Stock F-only), incl. VAT
  mrp: number;
  activePriceInclVat: number;
  offerStatus: 'Offer' | 'No Offer';
  source: 'branch_stock' | 'alternative_code' | 'current_stock' | 'manual';
  sourceTab?: string;
  flType?: 'F' | 'L' | '';
  stockQty?: number;
  spdStock?: number;
  spdTr?: number;
  kpWh?: number;
  warehouseStock?: number;
  isLubricant: boolean;
  vatRate: number; // 0.15 or 0.075
  unitType: EstimateUnitType;
  itemGroup: EstimateItemGroup;
}

export interface ParsedBranchEstimateStock {
  tabName: string;
  entries: AlternativeCodeEntry[];
  byCode: Map<string, AlternativeCodeEntry[]>;
  headerStatus: HeaderMatchStatus;
}

export interface AlternativeCodeRowRef {
  code: string;
  normalized: string;
  rowEntry: AlternativeCodeEntry;
}

export interface ParsedAlternativeCode {
  entries: AlternativeCodeEntry[];
  byCode: Map<string, AlternativeCodeEntry>;
  /** Maps any valid normalized code in Col B..G to all unique valid codes appearing in the same row(s). */
  altRowGroups: Map<string, AlternativeCodeRowRef[]>;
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
  | 'LUB Item'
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
  'LUB Item',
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
  priceSource: 'branch_stock' | 'alternative_code' | 'current_stock' | 'manual';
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
  runningKm?: string;
  model: string;
  subject?: string;
  billDate?: string; // ISO YYYY-MM-DD for Manual Labor Bill
  jobCardNo?: string; // Ref. Job Card No. for Manual Labor Bill
  refNo: string;
  printDate: string;
}

export function getTodayIsoDate(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatBillDateDisplay(isoDate: string | undefined): string {
  const raw = (isoDate ?? '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const yyyy = match[1];
    const mIdx = Number.parseInt(match[2], 10) - 1;
    const dd = match[3];
    const mmm = SHORT_MONTHS[mIdx] ?? 'Jan';
    return `${dd}-${mmm}-${yyyy}`;
  }
  if (raw) return raw;
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mmm = SHORT_MONTHS[now.getMonth()] ?? 'Jan';
  return `${dd}-${mmm}-${now.getFullYear()}`;
}

export const IN_HOUSE_DEFAULT_SUBJECT = 'Repair Estimate for Service.';
export const IN_HOUSE_DEFAULT_ADDRESS = '71, MOHAKHALI C/A, DHAKA-1212';

export const IN_HOUSE_TERMS: string[] = [
  '# Quotation Validity: 07(Seven) days from the date of quotation issue',
  '# Delivery Condition: Vehicle should be collected immediately after the repair. Vehicle will be shifted to nearest stock yard if not collected',
  '# VAT: Quoted price including VAT & We will provide 6.3 Mushok with bill.',
  '# Payment: Payment should be made during delivery of vehicle by cash or PO/DD/Online deposit/MICR should be given for clearance',
  '# Advance: 50% advance payment should be made for major work',
  '* If required any unforeseen work to complete the job extra amount will be charged.',
  '# We trust you will confirm your order and give us an opportunity to serve you to the best of our capability.',
];

export type EstimateServiceMode = 'paid' | 'in_house';

export interface EstimateDraftState {
  branch: EstimateBranchInfo;
  vehicle: EstimateVehicleInfo;
  parts: EstimatePartLine[];
  labour: EstimateLabourLine[];
  remarks: string;
  signatory: EstimateSignatory;
  serviceMode?: EstimateServiceMode;
}

export type EstimateBranchPresetKey = 'panchagarh' | 'tongi';

export interface EstimateBranchPreset {
  key: EstimateBranchPresetKey;
  label: string;
  companyTitle: string;
  branchLine: string;
  addressLine: string;
  mobileLine: string;
  stockSourceLabel: 'Current Stock' | 'Tongi_Stock';
  jobCardSourceLabel: 'All Open JobCard' | 'All Open JobCard (Tongi)';
  refBranchSegment: 'Panchagarh' | 'Tongi';
}

export const ESTIMATE_BRANCH_PRESETS: Record<EstimateBranchPresetKey, EstimateBranchPreset> = {
  panchagarh: {
    key: 'panchagarh',
    label: 'PTS-A (Panchagarh)',
    companyTitle: 'Nitol Motors Limited(Service)',
    branchLine: 'Brance Name: PTS-A (Panchagarh)',
    addressLine: 'Singpara, Panchagar Sadar, Panchagar',
    mobileLine: 'MOBILE: 01999099610',
    stockSourceLabel: 'Current Stock',
    jobCardSourceLabel: 'All Open JobCard',
    refBranchSegment: 'Panchagarh',
  },
  tongi: {
    key: 'tongi',
    label: 'PTS-A (Tongi)',
    companyTitle: 'Nitol Motors Limited(Service)',
    branchLine: 'Brance Name: PTS-A (Tongi)',
    addressLine: '100 Tongi Industrial Area, Gazipur',
    mobileLine: 'MOBILE: 9801168, 9810744, 9813207',
    stockSourceLabel: 'Tongi_Stock',
    jobCardSourceLabel: 'All Open JobCard (Tongi)',
    refBranchSegment: 'Tongi',
  },
};

export function detectBranchPresetKey(branchLine: string): EstimateBranchPresetKey {
  if (/tongi/i.test(branchLine)) return 'tongi';
  return 'panchagarh';
}

export const DEFAULT_BRANCH_INFO: EstimateBranchInfo = {
  companyTitle: ESTIMATE_BRANCH_PRESETS.panchagarh.companyTitle,
  branchLine: ESTIMATE_BRANCH_PRESETS.panchagarh.branchLine,
  addressLine: ESTIMATE_BRANCH_PRESETS.panchagarh.addressLine,
  mobileLine: ESTIMATE_BRANCH_PRESETS.panchagarh.mobileLine,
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

export function generateEstimateRef(
  date = new Date(),
  branchKey: EstimateBranchPresetKey = 'panchagarh'
): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const segment = ESTIMATE_BRANCH_PRESETS[branchKey].refBranchSegment;
  return `Quat./${segment}/${yyyy}${mm}${dd}-${hh}${min}`;
}

export function syncRefNoForBranch(
  currentRefNo: string,
  branchKey: EstimateBranchPresetKey
): string {
  const segment = ESTIMATE_BRANCH_PRESETS[branchKey].refBranchSegment;
  const trimmed = currentRefNo.trim();
  if (!trimmed) return generateEstimateRef(new Date(), branchKey);
  if (/^Quat\.?\/[^/]+\//i.test(trimmed)) {
    return trimmed.replace(/^Quat\.?\/[^/]+\//i, `Quat./${segment}/`);
  }
  return generateEstimateRef(new Date(), branchKey);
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

export function buildEstimatePdfFilename(
  refNo: string,
  model?: string,
  vehRegNo?: string
): string {
  const baseRef = sanitizeRefFilename(refNo);
  const parts = [baseRef];
  const cleanModel = (model ?? '').trim();
  const cleanReg = (vehRegNo ?? '').trim();
  if (cleanModel) parts.push(cleanModel);
  if (cleanReg) parts.push(cleanReg);
  return sanitizeRefFilename(parts.join(' '));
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
  const branch = loadSavedBranchInfo();
  const branchKey = detectBranchPresetKey(branch.branchLine);
  return {
    branch,
    vehicle: {
      vehRegNo: '',
      customerName: '',
      address: '',
      chassisNo: '',
      runningKm: '',
      model: '',
      subject: '',
      billDate: getTodayIsoDate(now),
      jobCardNo: '',
      refNo: generateEstimateRef(now, branchKey),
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
    serviceMode: 'paid',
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
        runningKm: typeof parsed.vehicle?.runningKm === 'string' ? parsed.vehicle.runningKm : '',
        subject: typeof parsed.vehicle?.subject === 'string' ? parsed.vehicle.subject : '',
        billDate:
          typeof parsed.vehicle?.billDate === 'string' && parsed.vehicle.billDate.trim()
            ? parsed.vehicle.billDate
            : fallback.vehicle.billDate,
        jobCardNo: typeof parsed.vehicle?.jobCardNo === 'string' ? parsed.vehicle.jobCardNo : '',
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
      serviceMode: parsed.serviceMode === 'in_house' ? 'in_house' : 'paid',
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

function findExactHeaderIdx(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const idx = normalized.indexOf(target);
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Classifies Tata Motors part code into Estimate group using the 2-digit group code.
 * Standard Tata 12-digit format: XXXX GG XXXXXX (positions 5 & 6, 0-based slice 4..6).
 */
export function classifyEstimateItemGroup(
  itemCode: string,
  isLubricant = false
): EstimateItemGroup {
  if (isLubricant) return 'LUB Item';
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
const INVALID_ALT_CODE_TOKENS = new Set([
  '0',
  '-',
  'N/A',
  'NA',
  'NIL',
  'NONE',
  'NULL',
  '#N/A',
  '#REF!',
  '#VALUE!',
  '#NAME?',
  '#ERROR!',
  '#DIV/0!',
]);

function isValidAltCodeCell(raw: string | undefined): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return false;
  if (INVALID_ALT_CODE_TOKENS.has(trimmed.toUpperCase())) return false;
  const norm = normalizeCode(trimmed);
  if (!norm || norm === '0') return false;
  return true;
}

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
      altRowGroups: new Map(),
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
  const altRowGroupMaps = new Map<string, Map<string, AlternativeCodeRowRef>>();

  // Exact column range for Alternative Code item codes: Col B (index 1) through Col G (index 6)
  const ALT_CODE_COL_START = 1;
  const ALT_CODE_COL_END = 6;
  const resolvedItemCol = itemCodeIdx !== -1 ? itemCodeIdx : 1; // fallback col B

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];

    // Collect all unique valid item codes across Col B..G (preserving sheet order)
    const rowCodeMap = new Map<string, string>(); // normalized -> display string
    for (let c = ALT_CODE_COL_START; c <= ALT_CODE_COL_END; c++) {
      const cell = (r[c] ?? '').trim();
      if (!isValidAltCodeCell(cell)) continue;
      const norm = normalizeCode(cell);
      if (!norm || rowCodeMap.has(norm)) continue;
      rowCodeMap.set(norm, cell);
    }

    const rawItemCell = (r[resolvedItemCol] ?? '').trim();
    const validPrimaryFromCol = isValidAltCodeCell(rawItemCell) ? rawItemCell : '';
    const firstRowCode = rowCodeMap.values().next().value ?? '';
    const itemCode = validPrimaryFromCol || firstRowCode;

    const rawAltCell =
      altCodeIdx !== -1 && altCodeIdx !== resolvedItemCol ? (r[altCodeIdx] ?? '').trim() : '';
    const validAltHeaderCell = isValidAltCodeCell(rawAltCell) ? rawAltCell : '';
    const descRaw = descIdx !== -1 ? (r[descIdx] ?? '').trim() : '';

    if (!itemCode && !validAltHeaderCell && rowCodeMap.size === 0 && !descRaw) continue;

    const normalizedCode = normalizeCode(itemCode);
    // Ensure primary/header alt codes are also tracked in rowCodeMap
    if (normalizedCode && !rowCodeMap.has(normalizedCode)) {
      rowCodeMap.set(normalizedCode, itemCode);
    }
    if (validAltHeaderCell) {
      const altHeaderNorm = normalizeCode(validAltHeaderCell);
      if (altHeaderNorm && !rowCodeMap.has(altHeaderNorm)) {
        rowCodeMap.set(altHeaderNorm, validAltHeaderCell);
      }
    }

    if (rowCodeMap.size === 0) continue;

    // Pick first sibling code different from primary itemCode as altCode display hint
    let altCode = validAltHeaderCell;
    if (!altCode || normalizeCode(altCode) === normalizedCode) {
      altCode = '';
      for (const [norm, display] of rowCodeMap.entries()) {
        if (norm !== normalizedCode) {
          altCode = display;
          break;
        }
      }
    }
    const normalizedAltCode = normalizeCode(altCode);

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
    const itemGroup = classifyEstimateItemGroup(effectiveCode, isLubricant);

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

    // Index every valid code in Col B..G of this row to every other valid code in this row
    if (rowCodeMap.size > 1) {
      const rowCodes = Array.from(rowCodeMap.entries());
      for (const [selfNorm] of rowCodes) {
        let groupMap = altRowGroupMaps.get(selfNorm);
        if (!groupMap) {
          groupMap = new Map<string, AlternativeCodeRowRef>();
          altRowGroupMaps.set(selfNorm, groupMap);
        }
        for (const [otherNorm, otherDisplay] of rowCodes) {
          if (otherNorm === selfNorm || groupMap.has(otherNorm)) continue;
          groupMap.set(otherNorm, {
            code: otherDisplay,
            normalized: otherNorm,
            rowEntry: entry,
          });
        }
      }
    }
  }

  const altRowGroups = new Map<string, AlternativeCodeRowRef[]>();
  for (const [k, groupMap] of altRowGroupMaps.entries()) {
    altRowGroups.set(k, Array.from(groupMap.values()));
  }

  const missingColumns: string[] = [];
  if (itemCodeIdx === -1) missingColumns.push('Item Code');
  if (headers.length <= COL_Q_IDX) missingColumns.push('Col Q (PTS Price)');
  if (headers.length <= COL_T_IDX) missingColumns.push('Col T (Offer Price)');

  return {
    entries,
    byCode,
    altRowGroups,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

/**
 * Parses Branch Stock tabs ("Current Stock" for Panchagarh, "Tongi_Stock" for Tongi)
 * strictly for Estimate Spare Parts sourcing:
 * - Column E (index 4): PTS Price (incl. VAT)
 * - Column G (index 6): F/L -> ONLY keep rows with 'F' or 'L' (skip everything else)
 * - Column M (index 12): Offer Price (incl. VAT) -> ONLY applied to 'F' items!
 *   'L' items ALWAYS use Col E (PTS Price) with offerStatus = 'No Offer'.
 * - Keeps separate entries for the same Item Code when both 'F' and 'L' rows exist.
 */
export function parseBranchStockForEstimate(
  rows: string[][],
  tabName: string,
  parsedIssues?: ParsedIssueReport | null
): ParsedBranchEstimateStock {
  if (rows.length === 0) {
    return {
      tabName,
      entries: [],
      byCode: new Map(),
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Itemcode', 'Col E (PTS Price)', 'Col G (F/L)'],
      },
    };
  }

  // Detect header row (handles both Row 1 and Row 2 header layouts)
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
      'discription',
      'description',
      'mrp',
      'f l',
      'fl',
      'qty',
      'group',
      'pts',
      'offer',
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
    'Part Code',
    'Part No',
    'Material Code',
  ]);
  const altCodeIdx = findHeaderIdx(headers, [
    'Alternator ItemCode',
    'Alternative Code',
    'Alternate ItemCode',
    'Alt ItemCode',
    'Alt Code',
  ]);
  const descIdx = findHeaderIdx(headers, ['Discription', 'Description', 'Desc', 'Part Name']);
  const groupIdx = findHeaderIdx(headers, ['Group', 'Item Group', 'Part Group']);
  const typeIdx = findHeaderIdx(headers, ['Type', 'Part Type', 'Purchase Type']);
  const qtyIdx = findHeaderIdx(headers, ['Qty', 'Quantity', 'Current Stock', 'Stock Qty', 'Stock']);
  const mrpIdx = findHeaderIdx(headers, ['MRP', 'M.R.P.', 'MRP Price']);
  const spdStockIdx = findExactHeaderIdx(headers, ['SPD Stock', 'Ob SPD Stock', 'OB SPD', 'SPD']);
  const spdTrIdx = findExactHeaderIdx(headers, ['SPD TR', 'SPD Transit', 'TR']);
  const kpWhIdx = findExactHeaderIdx(headers, ['KP WH', 'KP Warehouse', 'KP']);
  const hasWarehouseCols = spdStockIdx !== -1 || spdTrIdx !== -1 || kpWhIdx !== -1;

  // Exact column positions specified by user
  const COL_E_IDX = 4;  // PTS Price (incl. VAT)
  const COL_G_IDX = 6;  // F/L ('F' or 'L' only)
  const COL_M_IDX = 12; // Offer Price (incl. VAT, used for 'F' items ONLY)

  const resolvedItemCol = itemCodeIdx !== -1 ? itemCodeIdx : 1; // fallback Col B
  const resolvedDescCol = descIdx !== -1 ? descIdx : 3;         // fallback Col D
  const resolvedQtyCol = qtyIdx !== -1 ? qtyIdx : 7;            // fallback Col H

  const issueGroupByCode = new Map<string, string>();
  if (parsedIssues) {
    for (const row of parsedIssues.rawRows) {
      if (row.normalizedCode && row.group && !issueGroupByCode.has(row.normalizedCode)) {
        issueGroupByCode.set(row.normalizedCode, row.group);
      }
    }
  }

  const entries: AlternativeCodeEntry[] = [];
  const byCodeAndFl = new Map<string, AlternativeCodeEntry>();

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const rawFl = (r[COL_G_IDX] ?? '').trim().toUpperCase();
    // STRICTLY keep only F and L from Column G
    if (rawFl !== 'F' && rawFl !== 'L') continue;
    const flType: 'F' | 'L' = rawFl;

    const itemCode = (r[resolvedItemCol] ?? '').trim();
    const altCode =
      altCodeIdx !== -1 && altCodeIdx !== resolvedItemCol ? (r[altCodeIdx] ?? '').trim() : '';
    const description = (r[resolvedDescCol] ?? '').trim();
    if (!itemCode && !altCode) continue;

    const normalizedCode = normalizeCode(itemCode || altCode);
    if (!normalizedCode) continue;
    const normalizedAltCode = normalizeCode(altCode);

    const ptsPrice = r.length > COL_E_IDX ? parsePriceCell(r[COL_E_IDX]) : 0;
    const rawOfferPrice = r.length > COL_M_IDX ? parsePriceCell(r[COL_M_IDX]) : 0;
    // L-type items NEVER have an Offer Price — always use Col E (PTS Price)
    const offerPrice = flType === 'F' ? rawOfferPrice : 0;
    const activePriceInclVat = flType === 'F' && offerPrice > 0 ? offerPrice : ptsPrice;
    const offerStatus: 'Offer' | 'No Offer' =
      flType === 'F' && offerPrice > 0 ? 'Offer' : 'No Offer';

    const stockQty = resolvedQtyCol < r.length ? parseNumber(r[resolvedQtyCol] ?? '') : 0;
    const safeQty = Number.isFinite(stockQty) ? stockQty : 0;
    const rawSpd = spdStockIdx !== -1 ? parseNumber(r[spdStockIdx] ?? '') : 0;
    const rawTr = spdTrIdx !== -1 ? parseNumber(r[spdTrIdx] ?? '') : 0;
    const rawKp = kpWhIdx !== -1 ? parseNumber(r[kpWhIdx] ?? '') : 0;
    const spdStock = Number.isFinite(rawSpd) ? rawSpd : 0;
    const spdTr = Number.isFinite(rawTr) ? rawTr : 0;
    const kpWh = Number.isFinite(rawKp) ? rawKp : 0;
    const warehouseStock = hasWarehouseCols ? spdStock + spdTr + kpWh : undefined;
    const mrp = mrpIdx !== -1 ? parsePriceCell(r[mrpIdx]) : 0;
    const group =
      (groupIdx !== -1 ? (r[groupIdx] ?? '').trim() : '') ||
      issueGroupByCode.get(normalizedCode) ||
      '';
    const rawType = typeIdx !== -1 ? (r[typeIdx] ?? '').trim() : '';

    const compositeKey = `${normalizedCode}__${flType}`;
    const existing = byCodeAndFl.get(compositeKey);
    if (existing) {
      existing.stockQty = (existing.stockQty ?? 0) + safeQty;
      if (hasWarehouseCols) {
        existing.spdStock = (existing.spdStock ?? 0) + spdStock;
        existing.spdTr = (existing.spdTr ?? 0) + spdTr;
        existing.kpWh = (existing.kpWh ?? 0) + kpWh;
        existing.warehouseStock = (existing.spdStock ?? 0) + (existing.spdTr ?? 0) + (existing.kpWh ?? 0);
      }
      if (!existing.description && description) existing.description = description;
      if (existing.ptsPrice <= 0 && ptsPrice > 0) {
        existing.ptsPrice = ptsPrice;
        if (existing.offerStatus === 'No Offer') existing.activePriceInclVat = ptsPrice;
      }
      if (flType === 'F' && existing.offerPrice <= 0 && offerPrice > 0) {
        existing.offerPrice = offerPrice;
        existing.activePriceInclVat = offerPrice;
        existing.offerStatus = 'Offer';
      }
      continue;
    }

    const isLubricant = detectIsLubricant(itemCode || altCode, group, description);
    // Lubricants are always 15% VAT (both F and L); otherwise F=15%, L=7.5%
    const vatRate = isLubricant ? 0.15 : flType === 'L' ? 0.075 : 0.15;
    const unitType = detectEstimateUnitType(itemCode || altCode, description, isLubricant);
    const itemGroup = classifyEstimateItemGroup(itemCode || altCode, isLubricant);

    const entry: AlternativeCodeEntry = {
      itemCode: itemCode || altCode,
      normalizedCode,
      altCode,
      normalizedAltCode,
      description,
      group,
      type: rawType || (flType === 'F' ? 'FP' : 'LP'),
      fastLocal: flType,
      ptsPrice,
      offerPrice,
      mrp,
      activePriceInclVat,
      offerStatus,
      source: 'branch_stock',
      sourceTab: tabName,
      flType,
      stockQty: safeQty,
      spdStock: hasWarehouseCols ? spdStock : undefined,
      spdTr: hasWarehouseCols ? spdTr : undefined,
      kpWh: hasWarehouseCols ? kpWh : undefined,
      warehouseStock,
      isLubricant,
      vatRate,
      unitType,
      itemGroup,
    };

    entries.push(entry);
    byCodeAndFl.set(compositeKey, entry);
  }

  const byCode = new Map<string, AlternativeCodeEntry[]>();
  for (const entry of entries) {
    if (!entry.normalizedCode) continue;
    const list = byCode.get(entry.normalizedCode);
    if (list) list.push(entry);
    else byCode.set(entry.normalizedCode, [entry]);
  }

  const missingColumns: string[] = [];
  if (itemCodeIdx === -1) missingColumns.push('Itemcode');
  if (headers.length <= COL_E_IDX) missingColumns.push('Col E (PTS Price)');
  if (headers.length <= COL_G_IDX) missingColumns.push('Col G (F/L)');
  if (headers.length <= COL_M_IDX) missingColumns.push('Col M (Offer Price)');

  return {
    tabName,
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

export interface ParsedModelPartsMap {
  tabName: string;
  byModel: Map<string, Set<string>>;
  modelCount: number;
  linkCount: number;
  rawModels: { key: string; label: string }[];
}

function normalizeModelMatchKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
}

/**
 * Parses the "All (Model & Parts)" sheet tab:
 *   Column B (index 1) = Model (supports single model or comma-separated list of models)
 *   Column C (index 2) = Item Code
 * Supports both repeated model rows and merged Column B cells (resetting on empty rows).
 */
export function parseModelPartsTab(rows: string[][], tabName: string): ParsedModelPartsMap {
  const byModel = new Map<string, Set<string>>();
  const labelByKey = new Map<string, string>();
  let linkCount = 0;

  let startRow = 0;
  for (let r = 0; r < Math.min(rows.length, 5); r++) {
    const colB = (rows[r]?.[1] ?? '').trim().toLowerCase();
    const colC = (rows[r]?.[2] ?? '').trim().toLowerCase();
    if (/model/.test(colB) || /item|code|part/.test(colC)) {
      startRow = r + 1;
      break;
    }
  }

  let lastModelKeys: string[] = [];
  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row) {
      lastModelKeys = [];
      continue;
    }
    const rawModel = (row[1] ?? '').trim();
    const rawCode = (row[2] ?? '').trim();

    if (!rawModel && !rawCode) {
      lastModelKeys = [];
      continue;
    }

    if (rawModel) {
      const parts = rawModel
        .split(/[,;\n]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const keys: string[] = [];
      const seenInCell = new Set<string>();
      for (const part of parts) {
        const mKey = normalizeModelMatchKey(part);
        if (!mKey || seenInCell.has(mKey)) continue;
        seenInCell.add(mKey);
        keys.push(mKey);
        if (!labelByKey.has(mKey)) {
          labelByKey.set(mKey, part);
        }
      }
      if (keys.length > 0) {
        lastModelKeys = keys;
      }
    }

    const codeNorm = normalizeCode(rawCode);
    if (lastModelKeys.length === 0 || !codeNorm) continue;

    for (const mKey of lastModelKeys) {
      let set = byModel.get(mKey);
      if (!set) {
        set = new Set<string>();
        byModel.set(mKey, set);
      }
      if (!set.has(codeNorm)) {
        set.add(codeNorm);
        linkCount += 1;
      }
    }
  }

  const rawModels: { key: string; label: string }[] = [];
  for (const key of byModel.keys()) {
    rawModels.push({ key, label: labelByKey.get(key) ?? key });
  }

  return {
    tabName,
    byModel,
    modelCount: byModel.size,
    linkCount,
    rawModels,
  };
}

const EXCLUDED_MODEL_MATCH_KEYS = new Set(['UNSPECIFIED', 'FT45', 'ALT4000']);

const NAMED_MODEL_FAMILIES: { token: string; label: string; regex: RegExp }[] = [
  { token: 'SUPERACE', label: 'Super ACE', regex: /\bSUPER\s*ACE\b/ },
  { token: 'INDIGO', label: 'Indigo', regex: /\bINDIGO\b/ },
  { token: 'INDICA', label: 'Indica', regex: /\bINDICA\b/ },
  { token: 'INTRA', label: 'Intra', regex: /\bINTRA\b/ },
  { token: 'XENON', label: 'Xenon', regex: /\bXENON\b/ },
  { token: 'SUMO', label: 'Sumo', regex: /\bSUMO\b/ },
  { token: 'MAGIC', label: 'Magic', regex: /\bMAGIC\b/ },
  { token: 'VENTURE', label: 'Venture', regex: /\bVENTURE\b/ },
  { token: 'SAATHI', label: 'Saathi', regex: /\bSAATHI\b/ },
  { token: 'ACE', label: 'ACE', regex: /\bACE\b/ },
];

export function extractModelFamily(raw: string): { token: string; label: string } | null {
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;

  for (const fam of NAMED_MODEL_FAMILIES) {
    if (fam.regex.test(upper)) {
      return { token: fam.token, label: fam.label };
    }
  }

  // Match 3- or 4-digit chassis series numbers (e.g. 909, 407, 709, 207, 1109, 2518, 407L)
  const regex = /(?:^|[^A-Z0-9])(\d{3,4})(?:[A-Z](?![A-Z0-9])|[^0-9A-Z]|$)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(upper)) !== null) {
    const numStr = match[1];
    const num = Number.parseInt(numStr, 10);
    // Skip obvious calendar years when part of a longer label
    if (num >= 2005 && num <= 2035 && upper !== numStr) continue;
    if (num >= 100) {
      return { token: `NUM_${numStr}`, label: numStr };
    }
  }

  return null;
}

export interface ModelMatchSets {
  exactCodes: Set<string> | null;
  similarCodes: Set<string> | null;
  familyLabel: string | null;
}

/**
 * Resolves exact item codes AND similar-model-family item codes (excluding exact hits).
 * If the user enters a broad family query like "909", "407", "709", "Indigo", or "ACE",
 * all variant codes in that family are returned as similarCodes so the UI labels them "Similar Model".
 */
export function getModelMatchSets(
  parsed: ParsedModelPartsMap | null,
  vehicleModel: string
): ModelMatchSets {
  if (!parsed || parsed.modelCount === 0) {
    return { exactCodes: null, similarCodes: null, familyLabel: null };
  }
  const trimmed = vehicleModel.trim();
  const targetKey = normalizeModelMatchKey(trimmed);
  if (!targetKey) {
    return { exactCodes: null, similarCodes: null, familyLabel: null };
  }

  const family = extractModelFamily(trimmed);
  let exactCodes: Set<string> | null = null;

  const exactDirect = parsed.byModel.get(targetKey);
  if (exactDirect && exactDirect.size > 0) {
    exactCodes = exactDirect;
  } else {
    // Only do contained-name fallback when input is longer/more specific than a bare family name
    const isBareFamilyQuery = Boolean(
      family &&
        (targetKey === family.token || `NUM_${targetKey}` === family.token)
    );
    if (!isBareFamilyQuery) {
      let bestLen = 0;
      const containedMatches: string[] = [];
      for (const key of parsed.byModel.keys()) {
        if (EXCLUDED_MODEL_MATCH_KEYS.has(key) || key.length < 4) continue;
        if (targetKey.includes(key)) {
          if (key.length > bestLen) {
            bestLen = key.length;
            containedMatches.length = 0;
            containedMatches.push(key);
          } else if (key.length === bestLen) {
            containedMatches.push(key);
          }
        }
      }
      if (containedMatches.length > 0) {
        const merged = new Set<string>();
        for (const key of containedMatches) {
          const codes = parsed.byModel.get(key);
          if (codes) {
            for (const c of codes) merged.add(c);
          }
        }
        if (merged.size > 0) exactCodes = merged;
      }
    }
  }

  let similarCodes: Set<string> | null = null;
  if (family) {
    const mergedSimilar = new Set<string>();
    for (const m of parsed.rawModels) {
      if (EXCLUDED_MODEL_MATCH_KEYS.has(m.key)) continue;
      if (m.key === targetKey && exactCodes) continue;
      const mFamily = extractModelFamily(m.label);
      if (!mFamily || mFamily.token !== family.token) continue;
      const codes = parsed.byModel.get(m.key);
      if (!codes) continue;
      for (const c of codes) {
        if (exactCodes && exactCodes.has(c)) continue;
        mergedSimilar.add(c);
      }
    }
    if (mergedSimilar.size > 0) {
      similarCodes = mergedSimilar;
    }
  }

  return {
    exactCodes,
    similarCodes,
    familyLabel: family?.label ?? null,
  };
}

/**
 * Resolves the set of normalized item codes associated with the given vehicle model.
 * Tries exact normalized match first, then falls back to longest substring matches.
 */
export function getModelItemCodes(
  parsed: ParsedModelPartsMap | null,
  vehicleModel: string
): Set<string> | null {
  if (!parsed || parsed.modelCount === 0) return null;
  const targetKey = normalizeModelMatchKey(vehicleModel);
  if (!targetKey) return null;

  const exact = parsed.byModel.get(targetKey);
  if (exact && exact.size > 0) return exact;

  // Fallback 1: vehicle model contains a mapped model key (e.g. "LPT 3118 Lx TRUCK CHASSIS" -> "LPT 3118")
  let bestLen = 0;
  const containedMatches: string[] = [];
  for (const key of parsed.byModel.keys()) {
    if (key.length < 4) continue;
    if (targetKey.includes(key)) {
      if (key.length > bestLen) {
        bestLen = key.length;
        containedMatches.length = 0;
        containedMatches.push(key);
      } else if (key.length === bestLen) {
        containedMatches.push(key);
      }
    }
  }
  if (containedMatches.length > 0) {
    const merged = new Set<string>();
    for (const key of containedMatches) {
      const codes = parsed.byModel.get(key);
      if (codes) {
        for (const c of codes) merged.add(c);
      }
    }
    return merged.size > 0 ? merged : null;
  }

  // Fallback 2: mapped model key contains vehicle model (e.g. "3118" -> "LPT 3118")
  if (targetKey.length >= 4) {
    const merged = new Set<string>();
    for (const key of parsed.byModel.keys()) {
      if (key.includes(targetKey)) {
        const codes = parsed.byModel.get(key);
        if (codes) {
          for (const c of codes) merged.add(c);
        }
      }
    }
    return merged.size > 0 ? merged : null;
  }

  return null;
}

export function isModelMatchedItem(
  item: AlternativeCodeEntry,
  modelCodes?: Set<string> | null
): boolean {
  if (!modelCodes || modelCodes.size === 0) return false;
  if (item.normalizedCode && modelCodes.has(item.normalizedCode)) return true;
  if (item.normalizedAltCode && modelCodes.has(item.normalizedAltCode)) return true;
  return false;
}

export interface GroupedEstimateSearchResult {
  modelBranchF: AlternativeCodeEntry[];
  modelBranchL: AlternativeCodeEntry[];
  modelAlt: AlternativeCodeEntry[];
  similarBranchF: AlternativeCodeEntry[];
  similarBranchL: AlternativeCodeEntry[];
  similarAlt: AlternativeCodeEntry[];
  branchF: AlternativeCodeEntry[];
  branchL: AlternativeCodeEntry[];
  altMatches: AlternativeCodeEntry[];
  /** Sibling item codes from Col B..G of matching row(s) in the Alternative Code tab */
  relatedAltCodes: AlternativeCodeEntry[];
  flat: AlternativeCodeEntry[];
}

function rankSearchMatches(items: AlternativeCodeEntry[], rawQuery: string): AlternativeCodeEntry[] {
  const raw = rawQuery.trim();
  if (!raw) return [];
  const qLower = raw.toLowerCase();
  const normQ = normalizeCode(raw);
  const tokens = qLower.split(/\s+/).filter(Boolean);

  const exact: AlternativeCodeEntry[] = [];
  const startsWith: AlternativeCodeEntry[] = [];
  const partial: AlternativeCodeEntry[] = [];

  for (const item of items) {
    const code = item.normalizedCode;
    const alt = item.normalizedAltCode;
    const desc = item.description.toLowerCase();

    if (normQ && (code === normQ || (alt && alt === normQ))) {
      exact.push(item);
      continue;
    }
    if (normQ && (code.startsWith(normQ) || (alt && alt.startsWith(normQ)))) {
      startsWith.push(item);
      continue;
    }
    const codeHit = normQ && (code.includes(normQ) || (alt && alt.includes(normQ)));
    const descHit =
      tokens.length > 0 && tokens.every((t) => desc.includes(t) || code.toLowerCase().includes(t));
    if (codeHit || descHit) {
      partial.push(item);
    }
  }

  return [...exact, ...startsWith, ...partial];
}

/**
 * Search priority order:
 *   1. Exact Selected Model — Active Branch Stock (F then L) -> Alternative Code
 *   2. Similar Model Family — Active Branch Stock (F then L) -> Alternative Code
 *   3. Other Items          — Active Branch Stock (F then L) -> Alternative Code
 */
export function searchEstimateCatalogGrouped(
  query: string,
  branchStock: ParsedBranchEstimateStock | null,
  altCode: ParsedAlternativeCode | null,
  preferredModelCodes?: Set<string> | null,
  similarModelCodes?: Set<string> | null
): GroupedEstimateSearchResult {
  const raw = query.trim();
  if (!raw) {
    return {
      modelBranchF: [],
      modelBranchL: [],
      modelAlt: [],
      similarBranchF: [],
      similarBranchL: [],
      similarAlt: [],
      branchF: [],
      branchL: [],
      altMatches: [],
      relatedAltCodes: [],
      flat: [],
    };
  }

  const branchRanked = branchStock ? rankSearchMatches(branchStock.entries, raw) : [];

  // Exclude from Alternative Code any code already present in the Branch Stock results
  const foundInBranch = new Set<string>();
  for (const e of branchRanked) {
    if (e.normalizedCode) foundInBranch.add(e.normalizedCode);
    if (e.normalizedAltCode) foundInBranch.add(e.normalizedAltCode);
  }

  const altFiltered = (altCode ? rankSearchMatches(altCode.entries, raw) : []).filter((e) => {
    if (e.normalizedCode && foundInBranch.has(e.normalizedCode)) return false;
    if (e.normalizedAltCode && foundInBranch.has(e.normalizedAltCode)) return false;
    return true;
  });

  const classify = (item: AlternativeCodeEntry): 'model' | 'similar' | 'other' => {
    if (isModelMatchedItem(item, preferredModelCodes)) return 'model';
    if (isModelMatchedItem(item, similarModelCodes)) return 'similar';
    return 'other';
  };

  const modelBranchF: AlternativeCodeEntry[] = [];
  const modelBranchL: AlternativeCodeEntry[] = [];
  const similarBranchF: AlternativeCodeEntry[] = [];
  const similarBranchL: AlternativeCodeEntry[] = [];
  const branchF: AlternativeCodeEntry[] = [];
  const branchL: AlternativeCodeEntry[] = [];

  for (const e of branchRanked) {
    const tier = classify(e);
    if (e.flType === 'F') {
      if (tier === 'model') modelBranchF.push(e);
      else if (tier === 'similar') similarBranchF.push(e);
      else branchF.push(e);
    } else if (e.flType === 'L') {
      if (tier === 'model') modelBranchL.push(e);
      else if (tier === 'similar') similarBranchL.push(e);
      else branchL.push(e);
    }
  }

  const modelAlt: AlternativeCodeEntry[] = [];
  const similarAlt: AlternativeCodeEntry[] = [];
  const altMatches: AlternativeCodeEntry[] = [];

  for (const e of altFiltered) {
    const tier = classify(e);
    if (tier === 'model') modelAlt.push(e);
    else if (tier === 'similar') similarAlt.push(e);
    else altMatches.push(e);
  }

  const sortInStockFirst = (list: AlternativeCodeEntry[]): AlternativeCodeEntry[] => {
    const inStock: AlternativeCodeEntry[] = [];
    const outOfStock: AlternativeCodeEntry[] = [];
    for (const item of list) {
      if ((item.stockQty ?? 0) > 0) inStock.push(item);
      else outOfStock.push(item);
    }
    return inStock.length > 0 ? [...inStock, ...outOfStock] : list;
  };

  const rModelBranchF = sortInStockFirst(modelBranchF).slice(0, 12);
  const rModelBranchL = sortInStockFirst(modelBranchL).slice(0, 12);
  const rModelAlt = sortInStockFirst(modelAlt).slice(0, 12);
  const rSimilarBranchF = sortInStockFirst(similarBranchF).slice(0, 12);
  const rSimilarBranchL = sortInStockFirst(similarBranchL).slice(0, 12);
  const rSimilarAlt = sortInStockFirst(similarAlt).slice(0, 12);
  const rBranchF = sortInStockFirst(branchF).slice(0, 12);
  const rBranchL = sortInStockFirst(branchL).slice(0, 12);
  const rAltMatches = sortInStockFirst(altMatches).slice(0, 12);

  // When searching by an item code that appears in Col B..G of Alternative Code,
  // show ALL other valid codes from that same row(s), labeled "Alternative Code".
  const normQ = normalizeCode(raw);
  const relatedAltCodes: AlternativeCodeEntry[] = [];
  if (normQ && altCode?.altRowGroups.has(normQ)) {
    const shownCodes = new Set<string>([normQ]);
    for (const item of [
      ...rModelBranchF,
      ...rModelBranchL,
      ...rModelAlt,
      ...rSimilarBranchF,
      ...rSimilarBranchL,
      ...rSimilarAlt,
      ...rBranchF,
      ...rBranchL,
      ...rAltMatches,
    ]) {
      if (item.normalizedCode) shownCodes.add(item.normalizedCode);
    }

    const refs = altCode.altRowGroups.get(normQ) ?? [];
    for (const ref of refs) {
      if (!ref.normalized || shownCodes.has(ref.normalized)) continue;
      shownCodes.add(ref.normalized);

      // Prefer real Branch Stock F/L entry(ies) so live stock qty, F/L type, & price show
      const branchHits = branchStock?.byCode.get(ref.normalized);
      if (branchHits && branchHits.length > 0) {
        for (const bh of branchHits) {
          relatedAltCodes.push(bh);
        }
        continue;
      }

      // Next prefer the code's own row in Alternative Code tab (own Col Q / T price & desc)
      const ownAltEntry = altCode.byCode.get(ref.normalized);
      if (ownAltEntry && ownAltEntry.normalizedCode === ref.normalized) {
        relatedAltCodes.push(ownAltEntry);
        continue;
      }

      // Otherwise expose the code directly using the matched row's metadata & Col Q / T price
      const base = ownAltEntry ?? ref.rowEntry;
      relatedAltCodes.push({
        ...base,
        itemCode: ref.code,
        normalizedCode: ref.normalized,
        altCode: raw,
        normalizedAltCode: normQ,
        source: 'alternative_code',
        unitType: detectEstimateUnitType(ref.code, base.description, base.isLubricant),
        itemGroup: classifyEstimateItemGroup(ref.code, base.isLubricant),
      });
    }
  }

  const rRelatedAltCodes = sortInStockFirst(relatedAltCodes).slice(0, 24);

  return {
    modelBranchF: rModelBranchF,
    modelBranchL: rModelBranchL,
    modelAlt: rModelAlt,
    similarBranchF: rSimilarBranchF,
    similarBranchL: rSimilarBranchL,
    similarAlt: rSimilarAlt,
    branchF: rBranchF,
    branchL: rBranchL,
    altMatches: rAltMatches,
    relatedAltCodes: rRelatedAltCodes,
    flat: [
      ...rModelBranchF,
      ...rModelBranchL,
      ...rModelAlt,
      ...rSimilarBranchF,
      ...rSimilarBranchL,
      ...rSimilarAlt,
      ...rBranchF,
      ...rBranchL,
      ...rAltMatches,
      ...rRelatedAltCodes,
    ],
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
      const itemGroup = classifyEstimateItemGroup(s.itemCode, isLubricant);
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

const PLACEHOLDER_VEH_TOKENS = new Set([
  'NA',
  'NIL',
  'NONE',
  'NEW',
  'ONTEST',
  'UNREG',
  'UNREGISTERED',
  'UR',
  'TEMP',
  'TBA',
  'PENDING',
  'WITHOUTNO',
  'NONUMBER',
  'CHASSIS',
  'CHASIS',
  'UNKNOWN',
]);

/**
 * Normalizes Bangladesh vehicle registration plates so abbreviated and full forms match:
 * e.g. "DHAKA METRO-U-11-5714" <-> "DM-U-11-5714", "KUSHTIA- MA 11-0147" <-> "KUSHTIA MA 11-0147".
 */
export function normalizeVehRegSearchKey(raw: string | undefined): string {
  if (!raw) return '';
  let s = raw.trim().toUpperCase();
  if (!s) return '';

  // Normalize metro prefixes to canonical short keys before stripping punctuation
  s = s
    .replace(/\bDHAKA[\s.-]*METRO(?:POLITAN)?\b/g, 'DM')
    .replace(/\bD[\s.]+M(?:\b|\.)/g, 'DM')
    .replace(/\b(?:CHATTO(?:GRAM)?|CHITTAGONG)[\s.-]*METRO(?:POLITAN)?\b/g, 'CM')
    .replace(/\bSYLHET[\s.-]*METRO(?:POLITAN)?\b/g, 'SM')
    .replace(/\bRAJSHAHI[\s.-]*METRO(?:POLITAN)?\b/g, 'RM')
    .replace(/\bKHULNA[\s.-]*METRO(?:POLITAN)?\b/g, 'KM')
    .replace(/\bBARI[SH]?AL[\s.-]*METRO(?:POLITAN)?\b/g, 'BM')
    .replace(/\bRANGPUR[\s.-]*METRO(?:POLITAN)?\b/g, 'RPM')
    .replace(/\bGAZIPUR[\s.-]*METRO(?:POLITAN)?\b/g, 'GM');

  return s.replace(/[^A-Z0-9]+/g, '');
}

/**
 * Validates Veh. Reg. No (Col G) patterns for Estimate lookup:
 * - DHAKA METRO-U-11-5714 / DM-U-11-5714
 * - DHAKA METRO-GA-37-9912 / DM-GA-37-9912
 * - KUSHTIA- MA 11-0147 / KUSHTIA MA 11-0147
 * - OTC-XX-XXXX-XXXX
 */
export function isValidEstimateVehReg(raw: string | undefined): boolean {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return false;
  const compact = s.replace(/[^A-Z0-9]/g, '');
  if (!compact || PLACEHOLDER_VEH_TOKENS.has(compact)) return false;

  // OTC placeholder vehicle codes (e.g. OTC-XX-XXXX-XXXX)
  if (/^OTC[\s-]+[A-Z0-9]{1,8}(?:[\s-]+[A-Z0-9]{1,8})+$/.test(s)) {
    return true;
  }

  // BD Registration formats: <Region/Abbrev>[- ]<Series 1-4 letters>[- ]<1-2 digits>[- ]<3-5 digits>
  // Matches DHAKA METRO-U-11-5714, DM-U-11-5714, DHAKA METRO-GA-37-9912, DM-GA-37-9912,
  // KUSHTIA- MA 11-0147, KUSHTIA MA 11-0147, etc.
  if (/^[A-Z][A-Z.\s-]{0,28}?[\s-]+[A-Z]{1,4}[\s-]*\d{1,2}[\s-]+\d{3,5}$/.test(s)) {
    return true;
  }

  // Variant with combined digits: e.g. DHAKA METRO-TA-129681 or DM-TA129681
  if (/^[A-Z][A-Z.\s-]{0,28}?[\s-]+[A-Z]{1,4}[\s-]*\d{5,7}$/.test(s)) {
    return true;
  }

  return false;
}

/**
 * Validates Chassis No (Col J) patterns for Estimate lookup:
 * - Standard alphanumeric VIN / chassis numbers (e.g. 416472D5R700595, MAT445235HZR29564)
 * - CHASSIS-XXX-XXXXX pattern
 */
export function isValidEstimateChassisNo(raw: string | undefined): boolean {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return false;
  const compact = s.replace(/[^A-Z0-9]/g, '');
  if (!compact || PLACEHOLDER_VEH_TOKENS.has(compact)) return false;

  // Explicit CHASSIS-... pattern (e.g. CHASSIS-XXX-XXXXX)
  if (/^CHAS+IS[\s-]+[A-Z0-9]+(?:[\s-]+[A-Z0-9]+)*$/.test(s)) {
    return compact.length >= 9;
  }

  // Reject BD mobile numbers accidentally typed in chassis column
  if (/^01\d{9}$/.test(compact)) return false;

  // Standard VIN / chassis alphanumeric string (10..20 chars, >= 5 digits, no spaces)
  if (/^[A-Z0-9-]{10,22}$/.test(s) && compact.length >= 10 && compact.length <= 20) {
    const digitCount = (compact.match(/\d/g) ?? []).length;
    if (digitCount >= 5) return true;
  }

  return false;
}

export function buildVehicleLookupList(
  parsedOpenJobCards: ParsedOpenJobCards | null
): JobCardLookupEntry[] {
  if (!parsedOpenJobCards) return [];
  const byVehicleKey = new Map<string, JobCardLookupEntry>();

  for (const jc of parsedOpenJobCards.entries) {
    const normalizedModel = (jc.model ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '');
    if (normalizedModel === 'ALT4000') continue;

    const reg = jc.vehRegNo.trim();
    const chassis = (jc.chassisNo ?? '').trim();
    const regCompact = reg.toUpperCase().replace(/[^A-Z0-9]+/g, '');
    const chCompact = chassis.toUpperCase().replace(/[^A-Z0-9]+/g, '');

    const hasValidReg = isValidEstimateVehReg(reg) && (!chCompact || regCompact !== chCompact);
    const hasValidChassis = isValidEstimateChassisNo(chassis);
    if (!hasValidReg && !hasValidChassis) continue;

    const regKey = hasValidReg ? `R:${normalizeVehRegSearchKey(reg)}` : '';
    const chKey = hasValidChassis ? `C:${chCompact}` : '';
    const key = regKey || chKey;
    if (!key) continue;

    const existing = byVehicleKey.get(key);
    if (!existing) {
      byVehicleKey.set(key, jc);
      continue;
    }

    const existingHasValidReg = isValidEstimateVehReg(existing.vehRegNo);
    const pickBetterReg = (primary: string, fallback: string): string => {
      if (isValidEstimateVehReg(primary) && !isValidEstimateVehReg(fallback)) return primary;
      if (!isValidEstimateVehReg(primary) && isValidEstimateVehReg(fallback)) return fallback;
      // Prefer fuller metro label (e.g. "DHAKA METRO-U-11-5714" over "DM-U-11-5714")
      if (primary.length >= fallback.length) return primary;
      return fallback;
    };

    // Prefer the latest job card date while backfilling missing fields
    const existingIso = existing.isoDate ?? '';
    const currIso = jc.isoDate ?? '';
    if (currIso > existingIso) {
      byVehicleKey.set(key, {
        ...jc,
        vehRegNo: pickBetterReg(jc.vehRegNo, existing.vehRegNo),
        customerName: jc.customerName || existing.customerName,
        chassisNo: hasValidChassis ? jc.chassisNo : existing.chassisNo || jc.chassisNo,
        model: jc.model || existing.model,
      });
    } else if (currIso === existingIso) {
      byVehicleKey.set(key, {
        ...existing,
        vehRegNo: existingHasValidReg
          ? pickBetterReg(existing.vehRegNo, jc.vehRegNo)
          : jc.vehRegNo || existing.vehRegNo,
        customerName: existing.customerName || jc.customerName,
        chassisNo: isValidEstimateChassisNo(existing.chassisNo)
          ? existing.chassisNo
          : jc.chassisNo || existing.chassisNo,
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
  labourDisAmt: number;
  labourAfterDis: number;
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
  const labourDisAmt = labour.reduce((s, l) => {
    const price = Number.isFinite(l.price) && l.price > 0 ? l.price : 0;
    const pct =
      Number.isFinite(l.discountPct) && (l.discountPct ?? 0) > 0
        ? Math.min(100, l.discountPct ?? 0)
        : 0;
    return s + price * (pct / 100);
  }, 0);
  const labourAfterDis = labourTotal - labourDisAmt;
  const labourVat = labourAfterDis * 0.1; // 10% Labour VAT after discount
  const labourInclVat = labourAfterDis + labourVat;

  const grandTotalWoVat = partsWoVat + labourTotal;
  const grandTotalDiscount = partsDisAmt + labourDisAmt;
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
    labourDisAmt,
    labourAfterDis,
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
