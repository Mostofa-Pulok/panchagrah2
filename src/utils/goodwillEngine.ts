import * as XLSX from 'xlsx';
import type {
  GoodwillGroupKey,
  HeaderMatchStatus,
  JobCardLookupEntry,
} from '../types';
import {
  compactModelKey,
  normalizeModel,
  parseGoodwillGroup,
  parseNumber,
  parseSheetDate,
  resolveDisplayVehicleReg,
  toIsoDate,
  type ParsedAceMapping,
  type ParsedOpenJobCards,
} from './reportEngine';

export interface GoodwillGroupDefinition {
  key: GoodwillGroupKey;
  sheetTabName: string;
  shortLabel: string;
  reportTitle: string;
}

export const GOODWILL_GROUPS: GoodwillGroupDefinition[] = [
  {
    key: 'ace',
    sheetTabName: 'ACE',
    shortLabel: 'ACE',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION ( ACE )',
  },
  {
    key: 'tata_intra',
    sheetTabName: 'TATA Intra',
    shortLabel: 'TATA Intra',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION (TATA Intra)',
  },
  {
    key: '207_xenon',
    sheetTabName: '207 & XENON',
    shortLabel: '207 & XENON',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION (207 & XENON )',
  },
  {
    key: 'non_ace_407_1109',
    sheetTabName: 'NON ACE 407 TO 1109',
    shortLabel: 'NON ACE, 407 TO 1109',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION(NON ACE,407 TO 1109)',
  },
  {
    key: 'non_ace_above_1109',
    sheetTabName: 'NON ACE Above 1109',
    shortLabel: 'NON ACE, Above 1109',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION(NON ACE, Above 1109)',
  },
  {
    key: 'bus',
    sheetTabName: 'BUS',
    shortLabel: 'BUS',
    reportTitle: 'SUMMARY OF GOODWILL BILLS FOR NML - SALES DIVISION(BUS)',
  },
];

export interface GoodwillRevenueEntry {
  source: 'labor' | 'parts';
  rawJobRef: string;
  jobNo: string;
  amount: number;
  rawDate: string;
  isoDate: string | null;
}

export interface GoodwillModelGroupEntry {
  model: string;
  normalizedModel: string;
  compactModel: string;
  group: GoodwillGroupKey;
  rawGroup: string;
}

export interface ParsedRevenueReport {
  entries: GoodwillRevenueEntry[];
  minIsoDate: string | null;
  maxIsoDate: string | null;
  laborCreditCount: number;
  partsCreditCount: number;
  skippedWarrantyCount: number;
  headerStatus: HeaderMatchStatus;
}

export interface GoodwillBillRow {
  jobNo: string;
  customerName: string;
  model: string;
  vehRegNo: string;
  partsAmount: number;
  laborAmount: number;
  totalBillAmount: number;
  customerPaid: number;
  claimAmount: number;
  dateDisplay: string;
  isoDate: string;
  group: GoodwillGroupKey | null;
  rawGroup: string;
  matchedJobCard: boolean;
}

export interface GoodwillGroupReport {
  def: GoodwillGroupDefinition;
  rows: GoodwillBillRow[];
  totalParts: number;
  totalLabor: number;
  totalBill: number;
  totalCustomerPaid: number;
  totalClaim: number;
}

export interface GoodwillReport {
  groups: GoodwillGroupReport[];
  unassignedRows: GoodwillBillRow[];
  unmatchedJobCards: string[];
  unmatchedModels: { model: string; count: number }[];
  totals: {
    jobCount: number;
    parts: number;
    labor: number;
    bill: number;
    customerPaid: number;
    claim: number;
  };
  availableMonths: string[];
}

export type GoodwillPeriodMode = 'month' | 'range';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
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

const ADJUSTMENTS_STORAGE_KEY = 'nitol_goodwill_adjustments_v1';

export function loadGoodwillAdjustments(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ADJUSTMENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveGoodwillAdjustments(map: Record<string, string>): void {
  try {
    localStorage.setItem(ADJUSTMENTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function extractCreditJobNo(raw: string | undefined): {
  kind: 'credit' | 'warranty' | 'other';
  jobNo: string;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { kind: 'other', jobNo: '' };

  if (/^W\s*[_-]/i.test(trimmed)) {
    const numMatch = trimmed.replace(/^W\s*[_-]\s*/i, '').match(/\d+/);
    return { kind: 'warranty', jobNo: numMatch ? normalizeJobNumber(numMatch[0]) : '' };
  }

  if (/^C\s*[_-]/i.test(trimmed)) {
    const afterPrefix = trimmed.replace(/^C\s*[_-]\s*/i, '').trim();
    const numMatch = afterPrefix.match(/\d+/);
    if (!numMatch) return { kind: 'other', jobNo: '' };
    return { kind: 'credit', jobNo: normalizeJobNumber(numMatch[0]) };
  }

  return { kind: 'other', jobNo: '' };
}

export function normalizeJobNumber(raw: string | undefined): string {
  const digits = (raw ?? '').match(/\d+/g);
  if (!digits || digits.length === 0) return '';
  // Use last numeric token (e.g. JC-1297 -> 1297) and strip leading zeros while keeping "0"
  const picked = digits[digits.length - 1];
  return picked.replace(/^0+(?=\d)/, '');
}

export function formatGoodwillDate(isoOrRaw: string | undefined | null): string {
  if (!isoOrRaw) return '';
  const isoMatch = isoOrRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = isoMatch[3];
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day}-${SHORT_MONTHS[monthIdx]}-${year}`;
    }
  }
  const parsed = parseSheetDate(isoOrRaw);
  if (parsed) {
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mon = SHORT_MONTHS[parsed.getMonth()];
    return `${dd}-${mon}-${parsed.getFullYear()}`;
  }
  return isoOrRaw.trim();
}

export function formatGoodwillAmount(val: number): string {
  const rounded = Math.round(val);
  if (!Number.isFinite(rounded) || rounded === 0) return '-';
  return rounded.toLocaleString('en-US');
}

export function getMonthDateBounds(monthStr: string): { startDate: string; endDate: string } {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    const mm = String(m).padStart(2, '0');
    return { startDate: `${y}-${mm}-01`, endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function formatGoodwillPeriodLabel(
  mode: GoodwillPeriodMode,
  monthStr: string,
  startDate: string,
  endDate: string
): string {
  if (mode === 'month') {
    const match = monthStr.match(/^(\d{4})-(\d{2})$/);
    if (match) {
      const year = Number(match[1]);
      const monthIdx = Number(match[2]) - 1;
      const lastDay = new Date(year, monthIdx + 1, 0).getDate();
      if (monthIdx >= 0 && monthIdx < 12) {
        return `${MONTH_NAMES[monthIdx]}(01-${String(lastDay).padStart(2, '0')})-${year}`;
      }
    }
  }
  const startLabel = startDate ? formatGoodwillDate(startDate) : '—';
  const endLabel = endDate ? formatGoodwillDate(endDate) : '—';
  return `${startLabel} to ${endLabel}`;
}

export function shiftMonthStr(monthStr: string, delta: number): string {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  const base = match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : new Date();
  base.setMonth(base.getMonth() + delta);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function deriveBranchName(workshopName: string | undefined): string {
  const trimmed = (workshopName ?? '').trim();
  if (!trimmed) return 'Panchagarh';
  const stripped = trimmed
    .replace(/^pts(?:-a)?\s+/i, '')
    .replace(/^nitol\s*motors\s*(?:service)?\s*/i, '')
    .trim();
  if (/^panchagrah$/i.test(stripped)) return 'Panchagarh';
  return stripped || 'Panchagarh';
}

function detectDateColumnInRange(
  rows: string[][],
  headerIdx: number,
  startCol: number,
  endCol: number
): number {
  const headers = rows[headerIdx] ?? [];
  // Prefer header matching explicit date names
  for (let c = startCol; c <= endCol; c++) {
    const h = String(headers[c] ?? '').trim().toLowerCase();
    if (!h) continue;
    if (/(?:bill|inv|invoice|job|issue|service)?\s*date/.test(h)) {
      return c;
    }
  }
  // Fallback: inspect up to 40 data rows and pick the column with the most valid dates
  let bestCol = -1;
  let bestHits = 0;
  const maxRow = Math.min(rows.length, headerIdx + 45);
  for (let c = startCol; c <= endCol; c++) {
    let hits = 0;
    for (let r = headerIdx + 1; r < maxRow; r++) {
      const val = String(rows[r]?.[c] ?? '').trim();
      if (!val || /^\d+(?:\.\d+)?$/.test(val)) continue;
      if (parseSheetDate(val)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestCol = c;
    }
  }
  return bestHits >= 2 ? bestCol : -1;
}

function detectRevenueHeaderRow(rows: string[][]): number {
  const scanMax = Math.min(rows.length, 8);
  let bestIdx = 0;
  let bestScore = -1;
  for (let r = 0; r < scanMax; r++) {
    const cells = rows[r] ?? [];
    // If row already contains C_ or W_ job references, header must be above it
    if (cells.some((c) => /^[CW]\s*_\s*\d+/i.test(String(c ?? '').trim()))) {
      return Math.max(0, r - 1);
    }
    let score = 0;
    for (const raw of cells) {
      const t = String(raw ?? '').toLowerCase();
      if (/\bjob\b|\bjc\b/.test(t)) score += 3;
      if (/labou?r/.test(t)) score += 2;
      if (/part|spare|oil/.test(t)) score += 2;
      if (/date/.test(t)) score += 1;
      if (/bill|amount|amt|total|net/.test(t)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestIdx;
}

export function parseRevenueReportTab(
  rawRows: string[][],
  tabName: string
): ParsedRevenueReport {
  if (!rawRows || rawRows.length === 0) {
    return {
      entries: [],
      minIsoDate: null,
      maxIsoDate: null,
      laborCreditCount: 0,
      partsCreditCount: 0,
      skippedWarrantyCount: 0,
      headerStatus: { tabName, headers: [], rowCount: 0, missingColumns: ['Revenue Report data'] },
    };
  }

  const headerIdx = detectRevenueHeaderRow(rawRows);
  const headerRow = rawRows[headerIdx] ?? [];

  // Fixed columns specified by the user:
  // Labor section: A-I (0..8) -> Job Card No in Column D (3), Labor Amount in Column H (7)
  // Spare Parts & Oil section: K-V (10..21) -> Job Card No in Column N (13), S/Parts & Oil Amount in Column U (20)
  const LABOR_JC_COL = 3;
  const LABOR_AMT_COL = 7;
  const PARTS_JC_COL = 13;
  const PARTS_AMT_COL = 20;

  const laborDateCol = detectDateColumnInRange(rawRows, headerIdx, 0, 8);
  const partsDateCol = detectDateColumnInRange(rawRows, headerIdx, 10, 21);

  const entries: GoodwillRevenueEntry[] = [];
  let minIsoDate: string | null = null;
  let maxIsoDate: string | null = null;
  let laborCreditCount = 0;
  let partsCreditCount = 0;
  let skippedWarrantyCount = 0;

  const updateBounds = (iso: string | null) => {
    if (!iso) return;
    if (!minIsoDate || iso < minIsoDate) minIsoDate = iso;
    if (!maxIsoDate || iso > maxIsoDate) maxIsoDate = iso;
  };

  for (let r = headerIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r] ?? [];

    // 1. Labor section (D = Job No, H = Labor Amount)
    const rawLaborJc = String(row[LABOR_JC_COL] ?? '').trim();
    if (rawLaborJc) {
      const parsed = extractCreditJobNo(rawLaborJc);
      if (parsed.kind === 'warranty') {
        skippedWarrantyCount += 1;
      } else if (parsed.kind === 'credit' && parsed.jobNo) {
        const amt = parseNumber(String(row[LABOR_AMT_COL] ?? ''));
        const rawDate = laborDateCol !== -1 ? String(row[laborDateCol] ?? '').trim() : '';
        const dt = rawDate ? parseSheetDate(rawDate) : null;
        const isoDate = dt ? toIsoDate(dt) : null;
        updateBounds(isoDate);
        laborCreditCount += 1;
        entries.push({
          source: 'labor',
          rawJobRef: rawLaborJc,
          jobNo: parsed.jobNo,
          amount: amt,
          rawDate,
          isoDate,
        });
      }
    }

    // 2. Spare Parts & Oil section (N = Job No, U = S/Parts & Oil Amount)
    const rawPartsJc = String(row[PARTS_JC_COL] ?? '').trim();
    if (rawPartsJc) {
      const parsed = extractCreditJobNo(rawPartsJc);
      if (parsed.kind === 'warranty') {
        skippedWarrantyCount += 1;
      } else if (parsed.kind === 'credit' && parsed.jobNo) {
        const amt = parseNumber(String(row[PARTS_AMT_COL] ?? ''));
        const rawDate = partsDateCol !== -1 ? String(row[partsDateCol] ?? '').trim() : '';
        const dt = rawDate ? parseSheetDate(rawDate) : null;
        const isoDate = dt ? toIsoDate(dt) : null;
        updateBounds(isoDate);
        partsCreditCount += 1;
        entries.push({
          source: 'parts',
          rawJobRef: rawPartsJc,
          jobNo: parsed.jobNo,
          amount: amt,
          rawDate,
          isoDate,
        });
      }
    }
  }

  const headers = headerRow
    .map((c) => String(c ?? '').trim())
    .filter((h) => h.length > 0)
    .slice(0, 40);

  return {
    entries,
    minIsoDate,
    maxIsoDate,
    laborCreditCount,
    partsCreditCount,
    skippedWarrantyCount,
    headerStatus: {
      tabName,
      headers,
      rowCount: entries.length,
      missingColumns: entries.length === 0 ? ['No C_ credit rows found in Col D / Col N'] : [],
    },
  };
}

export function extractModelGroupMappings(
  aceMapping: ParsedAceMapping | null
): GoodwillModelGroupEntry[] {
  if (!aceMapping) return [];
  const out: GoodwillModelGroupEntry[] = [];
  const seen = new Set<string>();
  for (const e of aceMapping.entries) {
    const group = e.goodwillGroup ?? parseGoodwillGroup(e.rawGoodwillGroup);
    if (!group || !e.normalizedModel) continue;
    if (seen.has(e.normalizedModel)) continue;
    seen.add(e.normalizedModel);
    out.push({
      model: e.model,
      normalizedModel: e.normalizedModel,
      compactModel: e.compactModel,
      group,
      rawGroup: e.rawGoodwillGroup || '',
    });
  }
  return out;
}

export function buildGoodwillReport(params: {
  parsedRevenue: ParsedRevenueReport | null;
  openJobCards: ParsedOpenJobCards | null;
  aceMapping: ParsedAceMapping | null;
  storedModelGroups?: GoodwillModelGroupEntry[] | null;
  startDate: string;
  endDate: string;
  adjustments: Record<string, string>;
}): GoodwillReport | null {
  const {
    parsedRevenue,
    openJobCards,
    aceMapping,
    storedModelGroups,
    startDate,
    endDate,
    adjustments,
  } = params;

  if (!parsedRevenue || parsedRevenue.entries.length === 0) return null;

  // Build numeric job card lookup from All Open JobCard
  const jcByNumber = new Map<string, JobCardLookupEntry>();
  if (openJobCards) {
    for (const entry of openJobCards.entries) {
      const num = normalizeJobNumber(entry.jobCardNo);
      if (num && !jcByNumber.has(num)) {
        jcByNumber.set(num, entry);
      }
    }
  }

  // Build model -> goodwill group lookup from Column B -> Column F
  const groupByNormModel = new Map<string, { group: GoodwillGroupKey; raw: string }>();
  const groupByCompactModel = new Map<string, { group: GoodwillGroupKey; raw: string }>();

  if (storedModelGroups) {
    for (const mg of storedModelGroups) {
      if (mg.normalizedModel) {
        groupByNormModel.set(mg.normalizedModel, { group: mg.group, raw: mg.rawGroup });
      }
      if (mg.compactModel) {
        groupByCompactModel.set(mg.compactModel, { group: mg.group, raw: mg.rawGroup });
      }
    }
  }

  if (aceMapping) {
    for (const e of aceMapping.entries) {
      const g = e.goodwillGroup ?? parseGoodwillGroup(e.rawGoodwillGroup);
      if (!g) continue;
      if (e.normalizedModel) {
        groupByNormModel.set(e.normalizedModel, { group: g, raw: e.rawGoodwillGroup || '' });
      }
      if (e.compactModel) {
        groupByCompactModel.set(e.compactModel, { group: g, raw: e.rawGoodwillGroup || '' });
      }
    }
  }

  // Collect all available YYYY-MM months across revenue rows (and matched job card dates)
  const monthSet = new Set<string>();
  for (const rev of parsedRevenue.entries) {
    const jc = jcByNumber.get(rev.jobNo);
    const iso = rev.isoDate || jc?.isoDate || null;
    if (iso && iso.length >= 7) {
      monthSet.add(iso.slice(0, 7));
    }
  }
  const availableMonths = Array.from(monthSet).sort().reverse();

  // Filter entries by date window and aggregate per numeric job card number
  const aggMap = new Map<
    string,
    {
      jobNo: string;
      partsAmount: number;
      laborAmount: number;
      isoDate: string;
      rawDate: string;
    }
  >();

  for (const rev of parsedRevenue.entries) {
    const jc = jcByNumber.get(rev.jobNo);
    const effectiveIso = rev.isoDate || jc?.isoDate || '';

    if (startDate || endDate) {
      if (!effectiveIso) continue;
      if (startDate && effectiveIso < startDate) continue;
      if (endDate && effectiveIso > endDate) continue;
    }

    let bucket = aggMap.get(rev.jobNo);
    if (!bucket) {
      bucket = {
        jobNo: rev.jobNo,
        partsAmount: 0,
        laborAmount: 0,
        isoDate: effectiveIso,
        rawDate: rev.rawDate || jc?.jobDate || '',
      };
      aggMap.set(rev.jobNo, bucket);
    }

    if (rev.source === 'labor') {
      bucket.laborAmount += rev.amount;
    } else {
      bucket.partsAmount += rev.amount;
    }

    if (effectiveIso && (!bucket.isoDate || effectiveIso < bucket.isoDate)) {
      bucket.isoDate = effectiveIso;
      if (rev.rawDate) bucket.rawDate = rev.rawDate;
    }
  }

  const groupBuckets: Record<GoodwillGroupKey, GoodwillBillRow[]> = {
    ace: [],
    tata_intra: [],
    '207_xenon': [],
    non_ace_407_1109: [],
    non_ace_above_1109: [],
    bus: [],
  };
  const unassignedRows: GoodwillBillRow[] = [];
  const unmatchedJobCards: string[] = [];
  const unmatchedModelCounts = new Map<string, number>();

  for (const agg of aggMap.values()) {
    const jc = jcByNumber.get(agg.jobNo);
    const model = jc?.model ?? '';
    const normModel = normalizeModel(model);
    const compModel = compactModelKey(model);

    const groupMatch =
      (normModel ? groupByNormModel.get(normModel) : undefined) ||
      (compModel ? groupByCompactModel.get(compModel) : undefined);

    const partsAmount = Math.round(agg.partsAmount * 100) / 100;
    const laborAmount = Math.round(agg.laborAmount * 100) / 100;
    const totalBillAmount = partsAmount + laborAmount;
    const adjRaw = adjustments[agg.jobNo] ?? '';
    const customerPaid = adjRaw.trim() ? Math.max(0, parseNumber(adjRaw)) : 0;
    const claimAmount = Math.max(0, totalBillAmount - customerPaid);

    const row: GoodwillBillRow = {
      jobNo: agg.jobNo,
      customerName: jc?.customerName ?? '',
      model,
      vehRegNo: resolveDisplayVehicleReg(jc?.vehRegNo, jc?.chassisNo),
      partsAmount,
      laborAmount,
      totalBillAmount,
      customerPaid,
      claimAmount,
      dateDisplay: formatGoodwillDate(agg.isoDate || agg.rawDate || jc?.jobDate),
      isoDate: agg.isoDate || jc?.isoDate || '',
      group: groupMatch?.group ?? null,
      rawGroup: groupMatch?.raw ?? '',
      matchedJobCard: Boolean(jc),
    };

    if (!jc) {
      unmatchedJobCards.push(agg.jobNo);
    }

    if (row.group) {
      groupBuckets[row.group].push(row);
    } else {
      unassignedRows.push(row);
      const label = model || '(No model in Job Card)';
      unmatchedModelCounts.set(label, (unmatchedModelCounts.get(label) ?? 0) + 1);
    }
  }

  const sortRows = (rows: GoodwillBillRow[]) =>
    rows.sort((a, b) => {
      if (a.isoDate !== b.isoDate) return a.isoDate.localeCompare(b.isoDate);
      return Number(a.jobNo) - Number(b.jobNo);
    });

  const groups: GoodwillGroupReport[] = GOODWILL_GROUPS.map((def) => {
    const rows = sortRows(groupBuckets[def.key]);
    let totalParts = 0;
    let totalLabor = 0;
    let totalBill = 0;
    let totalCustomerPaid = 0;
    let totalClaim = 0;
    for (const r of rows) {
      totalParts += r.partsAmount;
      totalLabor += r.laborAmount;
      totalBill += r.totalBillAmount;
      totalCustomerPaid += r.customerPaid;
      totalClaim += r.claimAmount;
    }
    return {
      def,
      rows,
      totalParts,
      totalLabor,
      totalBill,
      totalCustomerPaid,
      totalClaim,
    };
  });

  sortRows(unassignedRows);

  const totals = groups.reduce(
    (acc, g) => ({
      jobCount: acc.jobCount + g.rows.length,
      parts: acc.parts + g.totalParts,
      labor: acc.labor + g.totalLabor,
      bill: acc.bill + g.totalBill,
      customerPaid: acc.customerPaid + g.totalCustomerPaid,
      claim: acc.claim + g.totalClaim,
    }),
    { jobCount: 0, parts: 0, labor: 0, bill: 0, customerPaid: 0, claim: 0 }
  );

  const unmatchedModels = Array.from(unmatchedModelCounts.entries())
    .map(([model, count]) => ({ model, count }))
    .sort((a, b) => b.count - a.count);

  return {
    groups,
    unassignedRows,
    unmatchedJobCards,
    unmatchedModels,
    totals,
    availableMonths,
  };
}

export function exportGoodwillWorkbookXlsx(params: {
  groups: GoodwillGroupReport[];
  branchName: string;
  periodLabel: string;
  fileName?: string;
}): void {
  const { groups, branchName, periodLabel, fileName } = params;
  const wb = XLSX.utils.book_new();

  for (const g of groups) {
    const aoa: (string | number)[][] = [
      ['NITOL MOTORS LTD. (SERVICE DIVISION)'],
      [`BRANCH NAME- ${branchName}`],
      [g.def.reportTitle],
      [`FOR THE PERIOD OF ${periodLabel}`],
      [],
      [
        'Sl',
        'Branch Name',
        'Job No',
        'Customer Name',
        'Model',
        'Vehicle Reg./Chassis no.',
        'Spare Parts & Oil',
        'Labor',
        'Total Bill Amount',
        'Customer Paid/Warranty Claim',
        'Claim Amount',
        'Date',
      ],
    ];

    const dataStartRow = 6; // 0-indexed
    if (g.rows.length === 0) {
      aoa.push([1, branchName, '', '', '', '', 0, 0, 0, 0, 0, '']);
    } else {
      g.rows.forEach((r, idx) => {
        aoa.push([
          idx + 1,
          idx === 0 ? branchName : '',
          Number(r.jobNo) || r.jobNo,
          r.customerName,
          r.model,
          r.vehRegNo,
          Math.round(r.partsAmount),
          Math.round(r.laborAmount),
          Math.round(r.totalBillAmount),
          r.customerPaid > 0 ? Math.round(r.customerPaid) : '',
          Math.round(r.claimAmount),
          r.dateDisplay,
        ]);
      });
    }

    const dataRowCount = Math.max(g.rows.length, 1);
    const totalRowIdx = dataStartRow + dataRowCount;

    aoa.push([
      '',
      '',
      '',
      '',
      '',
      'Grand Total',
      Math.round(g.totalParts),
      Math.round(g.totalLabor),
      Math.round(g.totalBill),
      g.totalCustomerPaid > 0 ? Math.round(g.totalCustomerPaid) : 0,
      Math.round(g.totalClaim),
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    const merges: XLSX.Range[] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 11 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 11 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 11 } },
      { s: { r: 3, c: 0 }, e: { r: 3, c: 11 } },
      { s: { r: totalRowIdx, c: 0 }, e: { r: totalRowIdx, c: 5 } },
    ];
    if (dataRowCount > 1) {
      merges.push({
        s: { r: dataStartRow, c: 1 },
        e: { r: dataStartRow + dataRowCount - 1, c: 1 },
      });
    }
    ws['!merges'] = merges;

    ws['!cols'] = [
      { wch: 5 },  // Sl
      { wch: 13 }, // Branch Name
      { wch: 9 },  // Job No
      { wch: 30 }, // Customer Name
      { wch: 24 }, // Model
      { wch: 24 }, // Vehicle Reg./Chassis no.
      { wch: 17 }, // Spare Parts & Oil
      { wch: 12 }, // Labor
      { wch: 15 }, // Total Bill Amount
      { wch: 18 }, // Customer Paid/Warranty Claim
      { wch: 13 }, // Claim Amount
      { wch: 14 }, // Date
    ];

    // Apply integer comma format to currency columns
    for (let r = dataStartRow; r <= totalRowIdx; r++) {
      for (const c of [6, 7, 8, 9, 10]) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        if (cell && typeof cell.v === 'number') {
          cell.z = '#,##0';
        }
      }
    }

    XLSX.utils.book_append_sheet(wb, ws, g.def.sheetTabName.slice(0, 31));
  }

  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  XLSX.writeFile(wb, fileName || `Sales-GoodWill-${safePeriod || 'report'}.xlsx`);
}
