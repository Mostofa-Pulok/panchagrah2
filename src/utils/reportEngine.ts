import type {
  AceCategory,
  AceModelMappingEntry,
  AppSettings,
  BucketMetrics,
  CanonicalItemName,
  ComputedReport,
  DeclarationNotes,
  DeclarationRowMetrics,
  GoodwillGroupKey,
  HeaderMatchStatus,
  IssueRecord,
  ItemCatalogEntry,
  JobCardLookupEntry,
  JobCardSummary,
  ServiceBucket,
} from '../types';

export const CANONICAL_ITEMS: CanonicalItemName[] = [
  'Engine Oil',
  'Air Filter (Primary)',
  'Air Filter (Secondary)',
  'Fuel Filter',
  'Oil Filter',
];

export const ENGINE_OIL_PACK_SIZE_MAP: Record<string, number> = {
  TMGOEOCH4001EX: 1,
  TMGOEOCH4003EX: 3,
  TMGOEOCH4005EX: 5,
  TMGOEOCH4007EX: 7.5,
  TMGOEOCH4010EX: 10,
  TMGOEOCH4015EX: 15,
  TMGOEOCH415W40EX: 210,
  TMGOEOCI4P001EX: 1,
  TMGOEOCI4P003EX: 3,
  TMGOEOCI4P005EX: 5,
  TMGOEOCI4P007EX: 7.5,
  TMGOEOCI4P010EX: 10,
  TMGOEOCI4P015EX: 15,
  TMGOEOCI4P15W40EX: 210,
};

const SETTINGS_STORAGE_KEY = 'nitol_scrap_dashboard_settings_v2';
const LEGACY_SETTINGS_STORAGE_KEY = 'nitol_scrap_dashboard_settings_v1';
const NOTES_STORAGE_PREFIX = 'nitol_scrap_notes_v1_';

export const DEFAULT_SETTINGS: AppSettings = {
  appsScriptUrl: ((import.meta.env.VITE_APPS_SCRIPT_URL as string | undefined) ?? '').trim(),
  spreadsheetInput: '',
  spreadsheetId: '',
  spreadsheetTitle: '',
  issueReportTab: '',
  itemListTab: '',
  openJobCardTab: '',
  aceMappingTab: '',
  currentStockTab: '',
  fleetCustomerTab: '',
  revenueReportTab: '',
  grvReceiptTab: '',
  alternativeCodeTab: '',
  tongiStockTab: '',
  tongiOpenJobCardTab: '',
  tongiIssueReportTab: '',
  workshopName: 'PTS Panchagrah',
  multiplyOilByPackSize: true,
  startDate: '2026-11-20',
  endDate: '',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const isOldDefaultLot3 =
        parsed.startDate === '2026-09-16' &&
        (!parsed.endDate || parsed.endDate === '2026-11-19' || parsed.endDate >= '2026-11-20');
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        startDate: isOldDefaultLot3
          ? '2026-11-20'
          : parsed.startDate || DEFAULT_SETTINGS.startDate,
      };
    }

    // Migrate previous settings while enabling exact Engine Oil Ltr conversion
    const legacyRaw = localStorage.getItem(LEGACY_SETTINGS_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as Partial<AppSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...legacyParsed,
        multiplyOilByPackSize: true,
      };
    }

    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadDeclarationNotes(
  spreadsheetId: string,
  startDate: string,
  endDate: string
): Record<string, DeclarationNotes> {
  if (!spreadsheetId) return {};
  try {
    const raw = localStorage.getItem(`${NOTES_STORAGE_PREFIX}${spreadsheetId}_${startDate}_${endDate}`);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, DeclarationNotes>;
  } catch {
    return {};
  }
}

export function saveDeclarationNotes(
  spreadsheetId: string,
  startDate: string,
  endDate: string,
  notes: Record<string, DeclarationNotes>
): void {
  if (!spreadsheetId) return;
  try {
    localStorage.setItem(
      `${NOTES_STORAGE_PREFIX}${spreadsheetId}_${startDate}_${endDate}`,
      JSON.stringify(notes)
    );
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

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeJobCard(jobCard: string): string {
  return jobCard.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function compactJobCardKey(jobCard: string): string {
  return jobCard.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeModel(model: string): string {
  return model.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function compactModelKey(model: string): string {
  return model.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const idx = normalized.indexOf(normalizeHeader(alias));
    if (idx !== -1) return idx;
  }
  // Partial fallback match
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const idx = normalized.findIndex((h) => h.includes(target));
    if (idx !== -1) return idx;
  }
  return -1;
}

function detectHeaderRowIndex(rows: string[][], requiredTokens: string[]): number {
  const scanLimit = Math.min(rows.length, 15);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < scanLimit; i++) {
    const joined = (rows[i] || []).map(normalizeHeader);
    let score = 0;
    for (const token of requiredTokens) {
      if (joined.some((cell) => cell === token || cell.includes(token))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function parseNumber(value: string): number {
  if (!value) return 0;
  const cleaned = value.replace(/,/g, '').replace(/[^\d.-]/g, '').trim();
  if (!cleaned) return 0;
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function parsePackSize(value: string): number {
  if (!value) return 1;
  const match = value.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!match) return 1;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function mapCanonicalItemName(rawName: string): CanonicalItemName | null {
  const n = rawName.toLowerCase().replace(/[^a-z0-9() ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return null;

  if (n.includes('air filter') && n.includes('primary')) return 'Air Filter (Primary)';
  if (n.includes('air filter') && n.includes('secondary')) return 'Air Filter (Secondary)';
  if (n.includes('fuel filter')) return 'Fuel Filter';
  if (n.includes('oil filter')) return 'Oil Filter';
  if (n.includes('engine oil') || n.includes('lube oil') || n === 'oil') return 'Engine Oil';

  return null;
}

export function classifyServiceBucket(issueType: string): ServiceBucket {
  const n = issueType.toLowerCase().trim();
  if (
    n.includes('free') ||
    n.includes('warranty') ||
    n === 'fs' ||
    n === 'ws' ||
    n.includes('fs/') ||
    n.includes('/ws')
  ) {
    return 'free';
  }
  return 'chargeable';
}

export function classifyAceCategory(rawAce: string, model: string): AceCategory | null {
  const combined = `${rawAce}`.toLowerCase().trim();
  if (combined) {
    if (
      combined.includes('non') ||
      combined.includes('no ace') ||
      combined.includes('no-ace') ||
      combined.includes('other')
    ) {
      return 'Non ACE';
    }
    if (combined.includes('ace')) {
      return 'ACE';
    }
  }

  const m = `${model}`.toLowerCase().trim();
  if (m) {
    if (m.includes('ace')) {
      return 'ACE';
    }
    return 'Non ACE';
  }

  return null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function makeLocalDate(year: number, month: number, day: number): Date | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function parseSheetDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;

  // Strip trailing time part if present (e.g., "16/09/2026 14:30:00")
  const datePart = s.split(/[ T]/)[0].trim();

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = datePart.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (isoMatch) {
    return makeLocalDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // 2. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (Bangladesh/workshop standard)
  const dmyMatch = datePart.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;

    // If second number > 12, it must be MM/DD/YYYY
    if (b > 12 && a <= 12) {
      return makeLocalDate(year, a, b);
    }
    return makeLocalDate(year, b, a);
  }

  // 3. Text month formats like "16-Sep-2026" or "16 Sep 2026"
  const textDmy = s.match(/^(\d{1,2})[\s./-]+([a-zA-Z]{3,9})[\s.,/-]+(\d{2,4})/);
  if (textDmy) {
    const day = Number(textDmy[1]);
    const month = MONTH_MAP[textDmy[2].toLowerCase()];
    let year = Number(textDmy[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month) return makeLocalDate(year, month, day);
  }

  // 4. "Sep 16, 2026"
  const textMdy = s.match(/^([a-zA-Z]{3,9})[\s./-]+(\d{1,2})[\s.,/-]+(\d{2,4})/);
  if (textMdy) {
    const month = MONTH_MAP[textMdy[1].toLowerCase()];
    const day = Number(textMdy[2]);
    let year = Number(textMdy[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month) return makeLocalDate(year, month, day);
  }

  // 5. Excel / Google Sheets serial number
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const utcDate = new Date(epoch.getTime() + serial * 86400000);
    return makeLocalDate(
      utcDate.getUTCFullYear(),
      utcDate.getUTCMonth() + 1,
      utcDate.getUTCDate()
    );
  }

  // 6. Native fallback
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return makeLocalDate(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
  }

  return null;
}

export interface ParsedItemList {
  entries: ItemCatalogEntry[];
  lookupByCode: Map<string, ItemCatalogEntry>;
  headerStatus: HeaderMatchStatus;
}

export function parseItemListTab(rows: string[][], tabName: string): ParsedItemList {
  if (rows.length === 0) {
    return {
      entries: [],
      lookupByCode: new Map(),
      headerStatus: { tabName, headers: [], rowCount: 0, missingColumns: ['Item Code', 'Item Name'] },
    };
  }

  const headerIdx = detectHeaderRowIndex(rows, ['item code', 'item name', 'pack size', 'unit']);
  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const slIdx = findColumnIndex(headers, ['SL', 'Sl. No.', 'SL No']);
  const codeIdx = findColumnIndex(headers, ['Item Code', 'Code', 'Part No']);
  const descIdx = findColumnIndex(headers, ['Discription', 'Description', 'Desc']);
  const nameIdx = findColumnIndex(headers, ['Item Name', 'Name', 'Category']);
  const packIdx = findColumnIndex(headers, ['Pack Size/ Qty.', 'Pack Size/ Qty', 'Pack Size', 'Pack Qty']);
  const unitIdx = findColumnIndex(headers, ['Unit', 'UOM', 'Measure']);

  const missingColumns: string[] = [];
  if (codeIdx === -1) missingColumns.push('Item Code');
  if (nameIdx === -1) missingColumns.push('Item Name');

  const entries: ItemCatalogEntry[] = [];
  const lookupByCode = new Map<string, ItemCatalogEntry>();

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const itemCode = codeIdx !== -1 ? (r[codeIdx] ?? '').trim() : '';
    const rawItemName = nameIdx !== -1 ? (r[nameIdx] ?? '').trim() : '';
    if (!itemCode && !rawItemName) continue;

    const normalizedCode = normalizeCode(itemCode);
    const fixedOilLtr = normalizedCode ? ENGINE_OIL_PACK_SIZE_MAP[normalizedCode] : undefined;
    const rawPackSize = packIdx !== -1 ? (r[packIdx] ?? '').trim() : '';
    const mappedName = mapCanonicalItemName(rawItemName);
    const entry: ItemCatalogEntry = {
      sl: slIdx !== -1 ? (r[slIdx] ?? '').trim() : String(i + 1),
      itemCode,
      normalizedCode,
      description: descIdx !== -1 ? (r[descIdx] ?? '').trim() : '',
      rawItemName,
      canonicalName: mappedName ?? (fixedOilLtr !== undefined ? 'Engine Oil' : null),
      packSize: fixedOilLtr !== undefined ? fixedOilLtr : parsePackSize(rawPackSize),
      rawPackSize: fixedOilLtr !== undefined ? `${fixedOilLtr} Ltr` : rawPackSize,
      unit: unitIdx !== -1 ? (r[unitIdx] ?? '').trim() || (fixedOilLtr !== undefined ? 'Ltr' : '') : fixedOilLtr !== undefined ? 'Ltr' : '',
    };

    entries.push(entry);
    if (normalizedCode) {
      lookupByCode.set(normalizedCode, entry);
    }
  }

  return {
    entries,
    lookupByCode,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

export interface ParsedIssueReport {
  rawRows: Omit<IssueRecord, 'effectiveQty' | 'packSizeApplied' | 'catalogMatch' | 'canonicalName'>[];
  headerStatus: HeaderMatchStatus;
}

export function parseIssueReportTab(rows: string[][], tabName: string): ParsedIssueReport {
  if (rows.length === 0) {
    return {
      rawRows: [],
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Item Code', 'Job Card No', 'Issue Date', 'Issue Type', 'Qty'],
      },
    };
  }

  const headerIdx = detectHeaderRowIndex(rows, [
    'item code',
    'job card no',
    'issue date',
    'issue type',
    'qty',
    'ace',
  ]);
  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const slIdx = findColumnIndex(headers, ['SL', 'Sl. No.', 'SL No']);
  const purchaseTypeIdx = findColumnIndex(headers, ['Purchase Type']);
  const codeIdx = findColumnIndex(headers, ['Item Code', 'Code', 'Part No']);
  const descIdx = findColumnIndex(headers, ['Description', 'Discription']);
  const addlDescIdx = findColumnIndex(headers, ["Add'l Description", 'Addl Description', 'Additional Description']);
  const groupIdx = findColumnIndex(headers, ['Group']);
  const detectedJobCardIdx = findColumnIndex(headers, ['Job Card No', 'Job Card', 'JC No', 'JC']);
  const jobCardIdx = detectedJobCardIdx !== -1 ? detectedJobCardIdx : (headers.length > 9 ? 9 : -1);
  const dateIdx = findColumnIndex(headers, ['Issue Date', 'Date']);
  const issueTypeIdx = findColumnIndex(headers, ['Issue Type', 'Service Type']);
  const qtyIdx = findColumnIndex(headers, ['Qty', 'Quantity', 'Issued Qty']);
  const unitPriceIdx = findColumnIndex(headers, ['Unit Price', 'Rate']);
  const amountIdx = findColumnIndex(headers, ['Amount', 'Total Amount', 'Total']);
  const modelIdx = findExactHeaderIndex(headers, ['Model', 'Vehicle Model']);
  const aceIdx = findExactHeaderIndex(headers, [
    'ACE or Non ACE',
    'ACE / Non ACE',
    'ACE/Non ACE',
    'ACE Non ACE',
    'ACE Status',
    'ACE',
  ]);

  const missingColumns: string[] = [];
  if (codeIdx === -1) missingColumns.push('Item Code');
  if (jobCardIdx === -1) missingColumns.push('Job Card No');
  if (dateIdx === -1) missingColumns.push('Issue Date');
  if (issueTypeIdx === -1) missingColumns.push('Issue Type');
  if (qtyIdx === -1) missingColumns.push('Qty');

  const rawRows: Omit<
    IssueRecord,
    'effectiveQty' | 'packSizeApplied' | 'catalogMatch' | 'canonicalName'
  >[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const itemCode = codeIdx !== -1 ? (r[codeIdx] ?? '').trim() : '';
    const jobCardNo = jobCardIdx !== -1 ? (r[jobCardIdx] ?? '').trim() : '';
    const rawIssueDate = dateIdx !== -1 ? (r[dateIdx] ?? '').trim() : '';
    const rawQtyStr = qtyIdx !== -1 ? (r[qtyIdx] ?? '').trim() : '';

    if (!itemCode && !jobCardNo && !rawIssueDate && !rawQtyStr) continue;

    const issueDate = parseSheetDate(rawIssueDate);
    const issueType = issueTypeIdx !== -1 ? (r[issueTypeIdx] ?? '').trim() : '';
    const model = modelIdx !== -1 ? (r[modelIdx] ?? '').trim() : '';
    const rawAceStatus = aceIdx !== -1 ? (r[aceIdx] ?? '').trim() : '';

    rawRows.push({
      id: `row_${i}_${normalizeCode(itemCode)}_${normalizeJobCard(jobCardNo)}`,
      sl: slIdx !== -1 ? (r[slIdx] ?? '').trim() : String(i + 1),
      purchaseType: purchaseTypeIdx !== -1 ? (r[purchaseTypeIdx] ?? '').trim() : '',
      itemCode,
      normalizedCode: normalizeCode(itemCode),
      description: descIdx !== -1 ? (r[descIdx] ?? '').trim() : '',
      additionalDescription: addlDescIdx !== -1 ? (r[addlDescIdx] ?? '').trim() : '',
      group: groupIdx !== -1 ? (r[groupIdx] ?? '').trim() : '',
      jobCardNo,
      normalizedJobCard: normalizeJobCard(jobCardNo),
      rawIssueDate,
      issueDate,
      isoDate: issueDate ? toIsoDate(issueDate) : null,
      issueType,
      serviceBucket: classifyServiceBucket(issueType),
      rawQty: parseNumber(rawQtyStr),
      unitPrice: unitPriceIdx !== -1 ? parseNumber(r[unitPriceIdx] ?? '') : 0,
      amount: amountIdx !== -1 ? parseNumber(r[amountIdx] ?? '') : 0,
      model,
      rawAceStatus,
      aceCategory: classifyAceCategory(rawAceStatus, model),
    });
  }

  return {
    rawRows,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: rawRows.length,
      missingColumns,
    },
  };
}

export interface ParsedOpenJobCards {
  entries: JobCardLookupEntry[];
  byJobCard: Map<string, JobCardLookupEntry>;
  byCompactJobCard: Map<string, JobCardLookupEntry>;
  headerStatus: HeaderMatchStatus;
}

export function parseOpenJobCardTab(rows: string[][], tabName: string): ParsedOpenJobCards {
  if (rows.length === 0) {
    return {
      entries: [],
      byJobCard: new Map(),
      byCompactJobCard: new Map(),
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Job Card No', 'Model'],
      },
    };
  }

  const headerIdx = detectHeaderRowIndex(rows, [
    'job card no',
    'service type',
    'job date',
    'customer name',
    'model',
  ]);
  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const slIdx = findColumnIndex(headers, ['SL', 'Sl. No.', 'SL No']);
  const jobCardIdx = findColumnIndex(headers, ['Job Card No', 'Job Card', 'JC No']);
  const serviceTypeIdx = findColumnIndex(headers, ['Service Type']);
  const jobDateIdx = findColumnIndex(headers, ['Job Date', 'Date']);
  const customerIdx = findColumnIndex(headers, ['Customer Name', 'Customer']);
  const modelIdx = findColumnIndex(headers, ['Model', 'Vehicle Model']);
  const vehRegIdx = findColumnIndex(headers, ['Veh. Reg. No', 'Veh Reg No', 'Reg No', 'Registration No', 'Vehicle Reg No', 'Veh Reg']);
  const kmIdx = findColumnIndex(headers, ['KM', 'Odometer', 'Mileage', 'K.M.']);
  const engineNoIdx = findColumnIndex(headers, ['Engine No', 'Engine Number', 'Eng No', 'Engine']);
  const chassisNoIdx = findColumnIndex(headers, ['Chassis No', 'Chassis Number', 'Chasis No', 'Chassis']);
  const floorGroupIdx = findColumnIndex(headers, ['Floor Group', 'Floor', 'Bay Group']);
  const closeStatusIdx = findColumnIndex(headers, ['Close Status', 'JC Status', 'Job Status', 'Status']);
  const billStatusIdx = findColumnIndex(headers, ['Bill Status', 'Billing Status', 'Invoice Status']);
  const labourAmtIdx = findColumnIndex(headers, ['Labour Amt', 'Labor Amt', 'Labour Amount', 'Labor Amount', 'Labour']);
  const spareAmtIdx = findColumnIndex(headers, ['Spare Amt', 'Spares Amt', 'Spare Amount', 'Parts Amt', 'Spare']);

  const missingColumns: string[] = [];
  if (jobCardIdx === -1) missingColumns.push('Job Card No');
  if (modelIdx === -1) missingColumns.push('Model');

  const entries: JobCardLookupEntry[] = [];
  const byJobCard = new Map<string, JobCardLookupEntry>();
  const byCompactJobCard = new Map<string, JobCardLookupEntry>();

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const jobCardNo = jobCardIdx !== -1 ? (r[jobCardIdx] ?? '').trim() : '';
    const model = modelIdx !== -1 ? (r[modelIdx] ?? '').trim() : '';
    if (!jobCardNo && !model) continue;

    const normalizedJobCard = normalizeJobCard(jobCardNo);
    const compactJobCard = compactJobCardKey(jobCardNo);
    const rawJobDate = jobDateIdx !== -1 ? (r[jobDateIdx] ?? '').trim() : '';
    const parsedDate = rawJobDate ? parseSheetDate(rawJobDate) : null;
    const rawKm = kmIdx !== -1 ? (r[kmIdx] ?? '').trim() : '';

    const rawVehRegNo = (vehRegIdx !== -1 ? (r[vehRegIdx] ?? '') : (r[6] ?? '')).trim();
    const rawChassisNo = (chassisNoIdx !== -1 ? (r[chassisNoIdx] ?? '') : (r[9] ?? '')).trim();
    const vehRegNo = resolveDisplayVehicleReg(rawVehRegNo, rawChassisNo);

    const rawServiceType = (serviceTypeIdx !== -1 ? (r[serviceTypeIdx] ?? '') : (r[2] ?? '')).trim();
    const rawBillStatus = (billStatusIdx !== -1 ? (r[billStatusIdx] ?? '') : (r[12] ?? '')).trim();
    const rawLabour = labourAmtIdx !== -1 ? (r[labourAmtIdx] ?? '') : (r[13] ?? '');
    const rawSpare = spareAmtIdx !== -1 ? (r[spareAmtIdx] ?? '') : (r[14] ?? '');

    const entry: JobCardLookupEntry = {
      sl: slIdx !== -1 ? (r[slIdx] ?? '').trim() : String(i + 1),
      jobCardNo,
      normalizedJobCard,
      compactJobCard,
      serviceType: rawServiceType,
      jobDate: rawJobDate,
      isoDate: parsedDate ? toIsoDate(parsedDate) : null,
      customerName: customerIdx !== -1 ? (r[customerIdx] ?? '').trim() : '',
      model,
      vehRegNo,
      rawKm,
      km: rawKm ? parseNumber(rawKm) : 0,
      engineNo: engineNoIdx !== -1 ? (r[engineNoIdx] ?? '').trim() : '',
      chassisNo: rawChassisNo,
      floorGroup: floorGroupIdx !== -1 ? (r[floorGroupIdx] ?? '').trim() : '',
      closeStatus: closeStatusIdx !== -1 ? (r[closeStatusIdx] ?? '').trim() : '',
      billStatus: rawBillStatus,
      labourAmt: parseNumber(rawLabour),
      spareAmt: parseNumber(rawSpare),
    };

    entries.push(entry);

    if (normalizedJobCard) {
      const existing = byJobCard.get(normalizedJobCard);
      if (!existing || (!existing.model && entry.model)) {
        byJobCard.set(normalizedJobCard, entry);
      }
    }
    if (compactJobCard) {
      const existingCompact = byCompactJobCard.get(compactJobCard);
      if (!existingCompact || (!existingCompact.model && entry.model)) {
        byCompactJobCard.set(compactJobCard, entry);
      }
    }
  }

  return {
    entries,
    byJobCard,
    byCompactJobCard,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

export interface ParsedAceMapping {
  entries: AceModelMappingEntry[];
  byModel: Map<string, AceModelMappingEntry>;
  byCompactModel: Map<string, AceModelMappingEntry>;
  headerStatus: HeaderMatchStatus;
}

function findExactHeaderIndex(headers: string[], exactAliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of exactAliases) {
    const idx = normalized.indexOf(normalizeHeader(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function isTruthyAceFlag(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return false;
  return !['0', 'no', 'n', 'false', '-', 'na', 'n/a', 'none'].includes(v);
}

function parseAceFromMappingRow(
  combinedCol: string,
  aceCol: string,
  nonAceCol: string
): AceCategory | null {
  const combined = combinedCol.trim().toLowerCase();
  if (combined) {
    if (
      combined.includes('non') ||
      combined.includes('no ace') ||
      combined.includes('no-ace') ||
      combined.includes('other')
    ) {
      return 'Non ACE';
    }
    if (combined.includes('ace')) {
      return 'ACE';
    }
  }

  const nonAceActive = isTruthyAceFlag(nonAceCol);
  const aceActive = isTruthyAceFlag(aceCol);

  if (nonAceActive && !aceActive) return 'Non ACE';
  if (aceActive && !nonAceActive) return 'ACE';

  if (nonAceCol.trim().toLowerCase().includes('non')) return 'Non ACE';
  if (aceCol.trim().toLowerCase().includes('ace') && !aceCol.trim().toLowerCase().includes('non')) {
    return 'ACE';
  }

  return null;
}

export function resolveDisplayVehicleReg(
  rawRegNo: string | undefined,
  rawChassisNo: string | undefined
): string {
  const reg = (rawRegNo ?? '').trim();
  const chassis = (rawChassisNo ?? '').trim();
  if (!chassis) return reg;
  if (!reg) return chassis;

  const regCompact = reg.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const chassisCompact = chassis.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!chassisCompact) return reg;

  // Empty or generic placeholder reg values (e.g. N/A, ON TEST, NEW, UNREG)
  if (
    !regCompact ||
    /^(NA|NIL|NONE|NEW|ONTEST|UNREG|UNREGISTERED|UR|TEMP|TBA|PENDING|WITHOUTNO|NONUMBER|CHASSIS|CHASIS)$/.test(
      regCompact
    )
  ) {
    return chassis;
  }

  // Exact match with full chassis number
  if (regCompact === chassisCompact) {
    return chassis;
  }

  // Direct suffix match: 4 or more trailing chars/digits of the chassis number
  if (
    regCompact.length >= 4 &&
    chassisCompact.length > regCompact.length &&
    chassisCompact.endsWith(regCompact)
  ) {
    return chassis;
  }

  // Placeholder prefix + trailing 4+ chassis chars (e.g. CH-12345, C/N 12345, ON TEST 12345)
  const strippedPrefix = reg
    .replace(/^(?:on\s*test|un[-\s]*reg(?:istered)?|u\s*\/\s*r|chassis|chasis|c\s*\/\s*n|ch\.?|new|temp|n\s*\/\s*a|nil)[\s\-:/#.]*/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (
    strippedPrefix.length >= 4 &&
    strippedPrefix.length < regCompact.length &&
    chassisCompact.length >= strippedPrefix.length &&
    chassisCompact.endsWith(strippedPrefix)
  ) {
    return chassis;
  }

  return reg;
}

export function parseGoodwillGroup(raw: string | undefined): GoodwillGroupKey | null {
  const s = (raw ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  if (/\bintra\b/.test(s)) {
    return 'tata_intra';
  }
  if (/\b207\b|xenon/.test(s)) {
    return '207_xenon';
  }
  if (/\bbus\b/.test(s)) {
    return 'bus';
  }
  if (s.includes('above') || />\s*1109/.test(s) || /1109\s*\+/.test(s) || s.includes('above1109')) {
    return 'non_ace_above_1109';
  }
  if (s.includes('407') || /407\s*(?:to|-|–)\s*1109/.test(s)) {
    return 'non_ace_407_1109';
  }
  if (s.includes('non') && s.includes('ace')) {
    return null;
  }
  if (/\bace\b/.test(s) || s === 'ace') {
    return 'ace';
  }
  return null;
}

export function parseAceMappingTab(rows: string[][], tabName: string): ParsedAceMapping {
  if (rows.length === 0) {
    return {
      entries: [],
      byModel: new Map(),
      byCompactModel: new Map(),
      headerStatus: {
        tabName,
        headers: [],
        rowCount: 0,
        missingColumns: ['Model', 'ACE or Non ACE'],
      },
    };
  }

  const headerIdx = detectHeaderRowIndex(rows, [
    'sl no',
    'model',
    'ace',
    'non ace',
    'ace or non ace',
  ]);
  const headers = rows[headerIdx] || [];
  const dataRows = rows.slice(headerIdx + 1);

  const slIdx = findColumnIndex(headers, ['Sl No', 'SL', 'Sl. No.']);
  const modelIdx = findColumnIndex(headers, ['Model', 'Vehicle Model']);
  // Use exact matching first so "ACE" does not collide with "ACE or Non ACE" or "Non ACE"
  const combinedAceIdx = findExactHeaderIndex(headers, [
    'ACE or Non ACE',
    'ACE / Non ACE',
    'ACE/Non ACE',
    'ACE Non ACE',
    'ACE Status',
  ]);
  const nonAceIdx = findExactHeaderIndex(headers, ['Non ACE', 'Non-ACE', 'NonACE', 'No ACE']);
  const aceOnlyIdx = findExactHeaderIndex(headers, ['ACE']);
  const goodwillGroupHeaderIdx = findColumnIndex(headers, [
    'Goodwill Group',
    'Goodwill',
    'Sales Group',
    'Division Group',
    'Group',
    'Category',
    'Model Group',
    'Segment',
  ]);
  // User specifies Column B (index 1) for Model and Column F (index 5) for Goodwill Group
  const resolvedModelIdx = modelIdx !== -1 ? modelIdx : 1;
  const resolvedGoodwillIdx = goodwillGroupHeaderIdx !== -1 ? goodwillGroupHeaderIdx : 5;

  const missingColumns: string[] = [];
  if (modelIdx === -1) missingColumns.push('Model');
  if (combinedAceIdx === -1 && nonAceIdx === -1 && aceOnlyIdx === -1) {
    missingColumns.push('ACE or Non ACE');
  }

  const entries: AceModelMappingEntry[] = [];
  const byModel = new Map<string, AceModelMappingEntry>();
  const byCompactModel = new Map<string, AceModelMappingEntry>();

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i] || [];
    const model = (r[resolvedModelIdx] ?? '').trim();
    if (!model) continue;

    const combinedVal = combinedAceIdx !== -1 ? (r[combinedAceIdx] ?? '').trim() : '';
    const aceVal = aceOnlyIdx !== -1 ? (r[aceOnlyIdx] ?? '').trim() : '';
    const nonAceVal = nonAceIdx !== -1 ? (r[nonAceIdx] ?? '').trim() : '';
    // Read Column F directly first when present, falling back to header-matched index
    const rawColF = (r[5] ?? '').trim();
    const rawHeaderVal =
      resolvedGoodwillIdx !== 5 ? (r[resolvedGoodwillIdx] ?? '').trim() : rawColF;
    const rawGoodwillGroup = parseGoodwillGroup(rawColF) ? rawColF : rawHeaderVal || rawColF;
    const goodwillGroup = parseGoodwillGroup(rawColF) ?? parseGoodwillGroup(rawHeaderVal);

    const normalizedModel = normalizeModel(model);
    const compactModel = compactModelKey(model);
    const aceCategory = parseAceFromMappingRow(combinedVal, aceVal, nonAceVal);

    const entry: AceModelMappingEntry = {
      sl: slIdx !== -1 ? (r[slIdx] ?? '').trim() : String(i + 1),
      model,
      normalizedModel,
      compactModel,
      aceCategory,
      goodwillGroup,
      rawGoodwillGroup,
    };

    entries.push(entry);

    if (normalizedModel) {
      const existing = byModel.get(normalizedModel);
      if (
        !existing ||
        (!existing.aceCategory && entry.aceCategory) ||
        (!existing.goodwillGroup && entry.goodwillGroup)
      ) {
        byModel.set(normalizedModel, {
          ...entry,
          aceCategory: entry.aceCategory ?? existing?.aceCategory ?? null,
          goodwillGroup: entry.goodwillGroup ?? existing?.goodwillGroup ?? null,
          rawGoodwillGroup: entry.rawGoodwillGroup || existing?.rawGoodwillGroup || '',
        });
      }
    }
    if (compactModel) {
      const existingCompact = byCompactModel.get(compactModel);
      if (
        !existingCompact ||
        (!existingCompact.aceCategory && entry.aceCategory) ||
        (!existingCompact.goodwillGroup && entry.goodwillGroup)
      ) {
        byCompactModel.set(compactModel, {
          ...entry,
          aceCategory: entry.aceCategory ?? existingCompact?.aceCategory ?? null,
          goodwillGroup: entry.goodwillGroup ?? existingCompact?.goodwillGroup ?? null,
          rawGoodwillGroup: entry.rawGoodwillGroup || existingCompact?.rawGoodwillGroup || '',
        });
      }
    }
  }

  return {
    entries,
    byModel,
    byCompactModel,
    headerStatus: {
      tabName,
      headers: headers.filter((h) => h.trim().length > 0),
      rowCount: entries.length,
      missingColumns,
    },
  };
}

export interface ResolvedModelAce {
  model: string;
  aceCategory: AceCategory | null;
  modelMatchedFromLookup: boolean;
  aceMatchedFromLookup: boolean;
}

export function resolveModelAndAce(
  raw: { jobCardNo: string; normalizedJobCard: string; model: string; rawAceStatus: string; aceCategory: AceCategory | null },
  parsedOpenJobCards?: ParsedOpenJobCards | null,
  parsedAceMapping?: ParsedAceMapping | null
): ResolvedModelAce {
  let resolvedModel = raw.model.trim();
  let modelMatchedFromLookup = false;

  if (parsedOpenJobCards && parsedOpenJobCards.entries.length > 0 && raw.normalizedJobCard) {
    const exactMatch = parsedOpenJobCards.byJobCard.get(raw.normalizedJobCard);
    const compactKey = compactJobCardKey(raw.jobCardNo);
    const lookupEntry = exactMatch ?? (compactKey ? parsedOpenJobCards.byCompactJobCard.get(compactKey) : undefined);
    if (lookupEntry?.model) {
      resolvedModel = lookupEntry.model;
      modelMatchedFromLookup = true;
    }
  }

  let resolvedAce: AceCategory | null = null;
  let aceMatchedFromLookup = false;

  if (parsedAceMapping && parsedAceMapping.entries.length > 0 && resolvedModel) {
    const normModel = normalizeModel(resolvedModel);
    const compactM = compactModelKey(resolvedModel);
    const aceEntry =
      parsedAceMapping.byModel.get(normModel) ??
      (compactM ? parsedAceMapping.byCompactModel.get(compactM) : undefined);
    if (aceEntry?.aceCategory) {
      resolvedAce = aceEntry.aceCategory;
      aceMatchedFromLookup = true;
    }
  }

  if (!resolvedAce) {
    if (raw.rawAceStatus.trim()) {
      resolvedAce = classifyAceCategory(raw.rawAceStatus, resolvedModel);
      if (resolvedAce) aceMatchedFromLookup = true;
    } else if (raw.aceCategory && (!parsedAceMapping || parsedAceMapping.entries.length === 0)) {
      resolvedAce = raw.aceCategory;
      aceMatchedFromLookup = true;
    } else if (resolvedModel) {
      // Fallback heuristic if model name itself mentions ACE, still flagged as unmatched in diagnostics
      resolvedAce = classifyAceCategory('', resolvedModel);
    }
  }

  return {
    model: resolvedModel,
    aceCategory: resolvedAce,
    modelMatchedFromLookup,
    aceMatchedFromLookup,
  };
}

function emptyBucket(): BucketMetrics {
  return { qty: 0, jobCardCount: 0, jobCards: [], lineCount: 0 };
}

function makeEmptyRow(
  rowKey: string,
  slNo: string,
  itemName: CanonicalItemName,
  measure: string,
  subLabel?: string,
  aceCategory?: AceCategory
): DeclarationRowMetrics {
  return {
    rowKey,
    slNo,
    itemName,
    subLabel,
    aceCategory,
    measure,
    free: emptyBucket(),
    chargeable: emptyBucket(),
    totalQty: 0,
    totalJobCardCount: 0,
    totalJobCards: [],
    totalAmount: 0,
    unclassifiedAceCount: 0,
  };
}

export function computeReport(
  parsedIssues: ParsedIssueReport,
  parsedItems: ParsedItemList,
  startDate: string,
  endDate: string,
  multiplyOilByPackSize: boolean,
  parsedOpenJobCards?: ParsedOpenJobCards | null,
  parsedAceMapping?: ParsedAceMapping | null
): ComputedReport {
  const rowSets = new Map<
    string,
    {
      freeJC: Set<string>;
      chargeableJC: Set<string>;
      totalJC: Set<string>;
    }
  >();

  const getSets = (key: string) => {
    let s = rowSets.get(key);
    if (!s) {
      s = { freeJC: new Set(), chargeableJC: new Set(), totalJC: new Set() };
      rowSets.set(key, s);
    }
    return s;
  };

  const engineOilAce = makeEmptyRow('engine_oil_ace', '1', 'Engine Oil', 'Ltr', 'Model: ACE', 'ACE');
  const engineOilNonAce = makeEmptyRow(
    'engine_oil_non_ace',
    '1',
    'Engine Oil',
    'Ltr',
    'Model: Non ACE',
    'Non ACE'
  );
  const airFilterPrimary = makeEmptyRow(
    'air_filter_primary',
    '13',
    'Air Filter (Primary)',
    'Nos'
  );
  const airFilterSecondary = makeEmptyRow(
    'air_filter_secondary',
    '14',
    'Air Filter (Secondary)',
    'Nos'
  );
  const fuelFilter = makeEmptyRow('fuel_filter', '15', 'Fuel Filter', 'Nos');
  const oilFilter = makeEmptyRow('oil_filter', '16', 'Oil Filter', 'Nos');

  const rowMap: Record<string, DeclarationRowMetrics> = {
    engine_oil_ace: engineOilAce,
    engine_oil_non_ace: engineOilNonAce,
    air_filter_primary: airFilterPrimary,
    air_filter_secondary: airFilterSecondary,
    fuel_filter: fuelFilter,
    oil_filter: oilFilter,
  };

  const allJobCards = new Set<string>();
  const freeJobCards = new Set<string>();
  const chargeableJobCards = new Set<string>();
  const oilUniqueJobCards = new Set<string>();

  const unmatchedMap = new Map<string, { code: string; description: string; count: number }>();
  const itemCodeUsage: Record<string, { qty: number; jobCards: Set<string>; lineCount: number }> = {};
  const jobCardMap = new Map<
    string,
    {
      jobCardNo: string;
      dates: Set<string>;
      latestIsoDate: string;
      issueTypes: Set<string>;
      models: Set<string>;
      aceCategories: Set<AceCategory>;
      hasFree: boolean;
      hasChargeable: boolean;
      totalOilLiters: number;
      totalFilterPieces: number;
      totalAmount: number;
      items: IssueRecord[];
    }
  >();

  let minIso: string | null = null;
  let maxIso: string | null = null;
  let invalidDateRows = 0;
  let totalAmount = 0;
  const matchedIssues: IssueRecord[] = [];

  // Lookup diagnostics for Engine Oil rows
  let oilRowsTotal = 0;
  let jobCardsMatchedModel = 0;
  let modelsMatchedAce = 0;
  const unmatchedJobCardCounts = new Map<string, { jobCardNo: string; count: number }>();
  const unmatchedModelCounts = new Map<string, { model: string; count: number }>();

  for (const raw of parsedIssues.rawRows) {
    if (!raw.isoDate) {
      invalidDateRows += 1;
      continue;
    }

    if (!minIso || raw.isoDate < minIso) minIso = raw.isoDate;
    if (!maxIso || raw.isoDate > maxIso) maxIso = raw.isoDate;

    // Filter by date range inclusively
    if (startDate && raw.isoDate < startDate) continue;
    if (endDate && raw.isoDate > endDate) continue;

    const catalogMatch = parsedItems.lookupByCode.get(raw.normalizedCode) ?? null;
    const fixedOilLtr = raw.normalizedCode
      ? ENGINE_OIL_PACK_SIZE_MAP[raw.normalizedCode]
      : undefined;

    const canonicalName: CanonicalItemName | null =
      catalogMatch?.canonicalName ?? (fixedOilLtr !== undefined ? 'Engine Oil' : null);

    if (!canonicalName) {
      if (raw.normalizedCode) {
        const existing = unmatchedMap.get(raw.normalizedCode);
        if (existing) {
          existing.count += 1;
        } else {
          unmatchedMap.set(raw.normalizedCode, {
            code: raw.itemCode,
            description: raw.description,
            count: 1,
          });
        }
      }
      continue;
    }

    const isOil = canonicalName === 'Engine Oil';
    const oilFactor = fixedOilLtr ?? catalogMatch?.packSize ?? 1;
    const packSizeApplied = isOil && multiplyOilByPackSize ? oilFactor : 1;
    const effectiveQty = raw.rawQty * packSizeApplied;

    const resolved = resolveModelAndAce(raw, parsedOpenJobCards, parsedAceMapping);
    let effectiveAce: AceCategory | null = null;
    let wasUnclassifiedAce = false;

    if (isOil) {
      oilRowsTotal += 1;
      if (resolved.model) {
        jobCardsMatchedModel += 1;
        if (resolved.aceMatchedFromLookup) {
          modelsMatchedAce += 1;
        } else {
          const mKey = normalizeModel(resolved.model);
          const prev = unmatchedModelCounts.get(mKey);
          if (prev) prev.count += 1;
          else unmatchedModelCounts.set(mKey, { model: resolved.model, count: 1 });
        }
      } else {
        const jcLabel = raw.jobCardNo || '(No Job Card)';
        const jcDiagKey = raw.normalizedJobCard || jcLabel;
        const prev = unmatchedJobCardCounts.get(jcDiagKey);
        if (prev) prev.count += 1;
        else unmatchedJobCardCounts.set(jcDiagKey, { jobCardNo: jcLabel, count: 1 });
      }

      if (resolved.aceCategory) {
        effectiveAce = resolved.aceCategory;
        if (!resolved.aceMatchedFromLookup) {
          wasUnclassifiedAce = true;
        }
      } else {
        effectiveAce = 'Non ACE';
        wasUnclassifiedAce = true;
      }
    }

    const record: IssueRecord = {
      ...raw,
      model: resolved.model,
      catalogMatch,
      canonicalName,
      packSizeApplied,
      effectiveQty,
      aceCategory: isOil ? effectiveAce : resolved.aceCategory,
    };

    matchedIssues.push(record);
    totalAmount += record.amount;

    // Track catalog usage
    if (!itemCodeUsage[record.normalizedCode]) {
      itemCodeUsage[record.normalizedCode] = { qty: 0, jobCards: new Set(), lineCount: 0 };
    }
    itemCodeUsage[record.normalizedCode].qty += record.effectiveQty;
    itemCodeUsage[record.normalizedCode].lineCount += 1;
    if (record.normalizedJobCard) {
      itemCodeUsage[record.normalizedCode].jobCards.add(record.normalizedJobCard);
    }

    // Track global unique job cards
    if (record.normalizedJobCard) {
      allJobCards.add(record.normalizedJobCard);
      if (record.serviceBucket === 'free') freeJobCards.add(record.normalizedJobCard);
      else chargeableJobCards.add(record.normalizedJobCard);
      if (isOil) oilUniqueJobCards.add(record.normalizedJobCard);
    }

    // Map to declaration row
    let targetRowKey = '';
    if (canonicalName === 'Engine Oil') {
      targetRowKey = effectiveAce === 'ACE' ? 'engine_oil_ace' : 'engine_oil_non_ace';
    } else if (canonicalName === 'Air Filter (Primary)') {
      targetRowKey = 'air_filter_primary';
    } else if (canonicalName === 'Air Filter (Secondary)') {
      targetRowKey = 'air_filter_secondary';
    } else if (canonicalName === 'Fuel Filter') {
      targetRowKey = 'fuel_filter';
    } else if (canonicalName === 'Oil Filter') {
      targetRowKey = 'oil_filter';
    }

    const targetRow = rowMap[targetRowKey];
    const sets = getSets(targetRowKey);
    const bucket = record.serviceBucket === 'free' ? targetRow.free : targetRow.chargeable;
    bucket.qty += record.effectiveQty;
    bucket.lineCount += 1;
    targetRow.totalQty += record.effectiveQty;
    targetRow.totalAmount += record.amount;
    if (wasUnclassifiedAce) targetRow.unclassifiedAceCount += 1;

    if (record.normalizedJobCard) {
      if (record.serviceBucket === 'free') sets.freeJC.add(record.normalizedJobCard);
      else sets.chargeableJC.add(record.normalizedJobCard);
      sets.totalJC.add(record.normalizedJobCard);
    }

    // Group by Job Card
    const jcKey = record.normalizedJobCard || `NO_JC_${record.id}`;
    let jc = jobCardMap.get(jcKey);
    if (!jc) {
      jc = {
        jobCardNo: record.jobCardNo || '(No Job Card)',
        dates: new Set(),
        latestIsoDate: record.isoDate ?? '',
        issueTypes: new Set(),
        models: new Set(),
        aceCategories: new Set(),
        hasFree: false,
        hasChargeable: false,
        totalOilLiters: 0,
        totalFilterPieces: 0,
        totalAmount: 0,
        items: [],
      };
      jobCardMap.set(jcKey, jc);
    }
    if (record.isoDate) {
      jc.dates.add(record.isoDate);
      if (record.isoDate > jc.latestIsoDate) jc.latestIsoDate = record.isoDate;
    }
    if (record.issueType) jc.issueTypes.add(record.issueType);
    if (record.model) jc.models.add(record.model);
    if (isOil && effectiveAce) jc.aceCategories.add(effectiveAce);
    if (record.serviceBucket === 'free') jc.hasFree = true;
    else jc.hasChargeable = true;
    if (isOil) jc.totalOilLiters += record.effectiveQty;
    else jc.totalFilterPieces += record.effectiveQty;
    jc.totalAmount += record.amount;
    jc.items.push(record);
  }

  // Finalize unique Job Card counts per row
  const orderedRows = [
    engineOilAce,
    engineOilNonAce,
    airFilterPrimary,
    airFilterSecondary,
    fuelFilter,
    oilFilter,
  ];

  for (const row of orderedRows) {
    const sets = getSets(row.rowKey);
    row.free.jobCards = Array.from(sets.freeJC).sort();
    row.free.jobCardCount = sets.freeJC.size;
    row.chargeable.jobCards = Array.from(sets.chargeableJC).sort();
    row.chargeable.jobCardCount = sets.chargeableJC.size;
    row.totalJobCards = Array.from(sets.totalJC).sort();
    row.totalJobCardCount = sets.totalJC.size;
  }

  const jobCards: JobCardSummary[] = Array.from(jobCardMap.entries())
    .map(([key, jc]) => ({
      normalizedJobCard: key,
      jobCardNo: jc.jobCardNo,
      issueDates: Array.from(jc.dates).sort(),
      latestIsoDate: jc.latestIsoDate,
      issueTypes: Array.from(jc.issueTypes),
      models: Array.from(jc.models),
      aceCategories: Array.from(jc.aceCategories),
      hasFree: jc.hasFree,
      hasChargeable: jc.hasChargeable,
      totalOilLiters: jc.totalOilLiters,
      totalFilterPieces: jc.totalFilterPieces,
      totalAmount: jc.totalAmount,
      items: jc.items,
    }))
    .sort((a, b) => (b.latestIsoDate || '').localeCompare(a.latestIsoDate || ''));

  const finalizedCodeUsage: Record<
    string,
    { qty: number; jobCardCount: number; lineCount: number }
  > = {};
  for (const [code, stats] of Object.entries(itemCodeUsage)) {
    finalizedCodeUsage[code] = {
      qty: stats.qty,
      jobCardCount: stats.jobCards.size,
      lineCount: stats.lineCount,
    };
  }

  const unmatchedCodesList = Array.from(unmatchedMap.values()).sort((a, b) => b.count - a.count);

  const engineOilCombinedQty = engineOilAce.totalQty + engineOilNonAce.totalQty;
  const totalFiltersIssued =
    airFilterPrimary.totalQty +
    airFilterSecondary.totalQty +
    fuelFilter.totalQty +
    oilFilter.totalQty;

  return {
    rows: {
      engineOilAce,
      engineOilNonAce,
      engineOilCombinedQty,
      engineOilTotalUniqueJobCards: oilUniqueJobCards.size,
      airFilterPrimary,
      airFilterSecondary,
      fuelFilter,
      oilFilter,
    },
    orderedRows,
    kpis: {
      uniqueJobCards: allJobCards.size,
      freeJobCards: freeJobCards.size,
      chargeableJobCards: chargeableJobCards.size,
      totalOilLiters: engineOilCombinedQty,
      aceOilLiters: engineOilAce.totalQty,
      nonAceOilLiters: engineOilNonAce.totalQty,
      totalFiltersIssued,
      totalAmount,
      matchedLineItems: matchedIssues.length,
      unmatchedIssueCodes: unmatchedCodesList.reduce((sum, item) => sum + item.count, 0),
      invalidDateRows,
    },
    matchedIssues: matchedIssues.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || '')),
    jobCards,
    itemCodeUsage: finalizedCodeUsage,
    unmatchedCodesList,
    lookupDiagnostics: {
      oilRowsTotal,
      jobCardsMatchedModel,
      modelsMatchedAce,
      unmatchedJobCards: Array.from(unmatchedJobCardCounts.values()).sort((a, b) => b.count - a.count),
      unmatchedModels: Array.from(unmatchedModelCounts.values()).sort((a, b) => b.count - a.count),
    },
    dateBounds: { minIso, maxIso },
    issueReportTotalRows: parsedIssues.rawRows.length,
  };
}

export function formatQty(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  if (Math.abs(value - Math.round(value)) < 0.0001) {
    return Math.round(value).toLocaleString('en-US');
  }
  return value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildDeclarationCsv(
  report: ComputedReport,
  workshopName: string,
  startDate: string,
  endDate: string,
  notes: Record<string, DeclarationNotes>
): string {
  const lines: string[] = [
    'Nitol Motors Ltd. (Service)',
    'Monthly Scrap Disposal Management (Approximate Declaration)',
    `Duration: ${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`,
    `Name of Workshop: ${workshopName}`,
    '',
    [
      'Sl. No.',
      'Item Name',
      'Category / Model',
      'Measure',
      'Free Service (1) Issued Qty',
      'Free Service (1) Nos. Job Card',
      'Chargeable (2) Issued Qty',
      'Chargeable (2) Nos. Job Card',
      'Grand Total (1+2) Total Issued Qty',
      'Grand Total (1+2) Total Nos. Job Card',
      'Declared for Ws disposal goods',
      'Remarks',
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  for (const row of report.orderedRows) {
    const n = notes[row.rowKey] ?? { declared: '', remarks: '' };
    const totalIssued =
      row.rowKey === 'engine_oil_ace'
        ? formatQty(report.rows.engineOilCombinedQty)
        : row.rowKey === 'engine_oil_non_ace'
        ? `(Included in combined ${formatQty(report.rows.engineOilCombinedQty)})`
        : formatQty(row.totalQty);

    lines.push(
      [
        row.slNo,
        row.itemName,
        row.subLabel ?? '',
        row.measure,
        formatQty(row.free.qty),
        row.free.jobCardCount,
        formatQty(row.chargeable.qty),
        row.chargeable.jobCardCount,
        totalIssued,
        row.totalJobCardCount,
        n.declared,
        n.remarks,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
