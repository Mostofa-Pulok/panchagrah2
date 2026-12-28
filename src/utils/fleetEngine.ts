import type { HeaderMatchStatus } from '../types';
import { escapeCsvCell } from './reportEngine';
import type { VehicleJobCardRecord, VehicleProfile, VehicleReport } from './vehicleEngine';

export interface FleetCustomerRow {
  id: string;
  customerName: string;
  normalizedCustomer: string;
  vehRegNo: string;
  normalizedReg: string;
  chassisNo: string;
  normalizedChassis: string;
  engineNo: string;
  model: string;
  fleetSize: number;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  category: string;
  status: string;
  notes: string;
  extra: Record<string, string>;
}

export interface ParsedFleetCustomers {
  rows: FleetCustomerRow[];
  extraHeaders: string[];
  hasVehicleColumns: boolean;
  headerStatus: HeaderMatchStatus;
}

export interface FleetVehicleEntry {
  id: string;
  rowId: string;
  vehRegNo: string;
  chassisNo: string;
  engineNo: string;
  model: string;
  notes: string;
  extra: Record<string, string>;
  matchedVehicle?: VehicleProfile;
  isDuplicateReg?: boolean;
  fromWorkshopOnly?: boolean;
}

export interface FleetCompanySummary {
  key: string;
  customerName: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  category: string;
  status: string;
  notes: string;
  extra: Record<string, string>;
  rows: FleetCustomerRow[];
  vehicleEntries: FleetVehicleEntry[];
  sheetVehicleCount: number;
  uniqueSheetVehicleCount: number;
  declaredFleetSize: number;
  matchedVehicles: VehicleProfile[];
  extraWorkshopVehicles: VehicleProfile[];
  matchedJobCards: VehicleJobCardRecord[];
  totalVisits: number;
  openJobCards: number;
  closedJobCards: number;
  totalLabourAmt: number;
  totalSpareAmt: number;
  totalSpendAmt: number;
  lastVisitIso: string;
  lastVisitDate: string;
  models: { model: string; count: number }[];
}

export interface FleetFacetItem {
  value: string;
  count: number;
}

export interface FleetReport {
  tabName: string;
  hasVehicleColumns: boolean;
  extraHeaders: string[];
  rows: FleetCustomerRow[];
  companies: FleetCompanySummary[];
  vehicleKeyToFleet: Map<string, string>;
  rowToMatchedVehicle: Map<string, VehicleProfile>;
  rowToVehicleStats: Map<string, { total: number; matched: number }>;
  rowToFleetName: Map<string, string>;
  facets: {
    categories: FleetFacetItem[];
    statuses: FleetFacetItem[];
  };
  kpis: {
    totalCompanies: number;
    totalRows: number;
    totalDeclaredVehicles: number;
    totalMatchedVehicles: number;
    visitedCompanies: number;
    totalJobCards: number;
    totalOpenJobCards: number;
    totalSpendAmt: number;
  };
}

export function normalizeFleetKey(raw: string | undefined): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export function normalizeCompanyName(raw: string | undefined): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCompanyMatchKey(raw: string | undefined): string {
  const base = (raw ?? '')
    .toLowerCase()
    .split(/,\s*(?:managing\s*director|m\.?\s*d\.?|proprietor|prop\.?|owner|director|c\/o|attn\.?)/i)[0]
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\blimited\b/g, 'ltd')
    .replace(/\bpvt\b/g, 'private')
    .replace(/\bxpress\b/g, 'express')
    .replace(/\s+/g, ' ')
    .trim();
  return base;
}

export function canonicalRegKey(raw: string | undefined): string {
  const k = normalizeFleetKey(raw).replace(/matro/g, 'metro');
  if (!k) return '';
  return k
    .replace(/^(?:dhakametro|dhakamet|dmetro|dhkmetro|dhaka)(?=[a-z]{1,4}\d{2,})/, 'dm')
    .replace(/^(?:chattametro|chittagongmetro|chattogrammetro|ctgmetro)(?=[a-z]{1,4}\d{2,})/, 'cm')
    .replace(/^(?:sylhetmetro|sylmetro)(?=[a-z]{1,4}\d{2,})/, 'sm')
    .replace(/^(?:rajshahimetro|rajmetro)(?=[a-z]{1,4}\d{2,})/, 'rm')
    .replace(/^(?:khulnametro)(?=[a-z]{1,4}\d{2,})/, 'km')
    .replace(/^(?:barishalmetro|barisalmetro)(?=[a-z]{1,4}\d{2,})/, 'bm')
    .replace(/^(?:rangpurmetro)(?=[a-z]{1,4}\d{2,})/, 'rpm')
    .replace(/^(?:gazipurmetro)(?=[a-z]{1,4}\d{2,})/, 'gm');
}

const VEHICLE_COL_HEADER_PATTERNS = [
  /^veh(?:icle)?\s*reg(?:istration)?(?:\s*nos?|\s*numbers?)?\s*\d*$/,
  /^reg(?:istration)?\s*(?:nos?|numbers?)?\s*\d*$/,
  /^veh(?:icle)?\s*(?:nos?|numbers?|list|s)?\s*\d*$/,
  /^truck\s*(?:nos?|numbers?|s)?\s*\d*$/,
  /^bus\s*(?:nos?|numbers?|s)?\s*\d*$/,
  /^fleet\s*(?:veh(?:icle)?s?|reg(?:istration)?s?|nos?|numbers?)\s*\d*$/,
  /^plate\s*(?:nos?|numbers?)?\s*\d*$/,
];

const IGNORE_REG_TOKENS = new Set(['', '-', '--', '—', 'na', 'n/a', 'nil', 'none', 'tbd', 'new']);

function isVehicleColumnHeader(label: string): boolean {
  const norm = normalizeHeader(label);
  if (!norm) return false;
  return VEHICLE_COL_HEADER_PATTERNS.some((p) => p.test(norm));
}

function isLikelyStandaloneReg(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 40) return false;
  if (trimmed.includes('@')) return false;
  if (/^\+?\d[\d\s\-()]{6,}$/.test(trimmed)) return false; // phone numbers / plain numbers
  if (/^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(trimmed)) return false; // dates
  const hasLetters = /[a-z]/i.test(trimmed);
  const digitCount = (trimmed.match(/\d/g) ?? []).length;
  if (!hasLetters || digitCount < 3) return false;
  return (
    /(?:metro|dhaka|chatta|chittagong|chattogram|sylhet|rajshahi|khulna|baris|rangpur|gazipur|\b(?:dm|cm|sm|rm|km|bm|gm)\b)/i.test(
      trimmed
    ) || /^[a-z]{2,4}[\s\-]+\d{2}[\s\-]+\d{3,4}$/i.test(trimmed)
  );
}

export function splitMultiVehicleText(raw: string): string[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return [];

  // Primary delimiters: newline, semicolon, pipe, comma
  const primaryParts = trimmed
    .split(/[\r\n;|,]+/)
    .map((s) => s.trim())
    .filter((s) => s && !IGNORE_REG_TOKENS.has(s.toLowerCase()));

  const result: string[] = [];
  for (const part of primaryParts) {
    // Handle slash-separated regs only when each segment looks like a complete vehicle reg
    if (part.includes('/')) {
      const slashParts = part.split('/').map((s) => s.trim()).filter(Boolean);
      const allLookLikeRegs =
        slashParts.length > 1 &&
        slashParts.every(
          (p) => p.length >= 6 && /[a-z]/i.test(p) && (p.match(/\d/g) ?? []).length >= 3
        );
      if (allLookLikeRegs) {
        result.push(...slashParts);
        continue;
      }
    }
    result.push(part);
  }

  return result;
}

function extractRowVehicleTokens(row: FleetCustomerRow): string[] {
  const tokens: string[] = [];

  if (row.vehRegNo) {
    tokens.push(...splitMultiVehicleText(row.vehRegNo));
  }

  for (const [header, val] of Object.entries(row.extra)) {
    if (!val) continue;
    const parts = splitMultiVehicleText(val);
    if (isVehicleColumnHeader(header)) {
      tokens.push(...parts);
    } else if (parts.length > 0 && parts.every((p) => isLikelyStandaloneReg(p))) {
      tokens.push(...parts);
    }
  }

  return tokens;
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFleetSize(raw: string): number {
  const cleaned = raw.replace(/,/g, '').match(/\d+/);
  if (!cleaned) return 0;
  const n = Number(cleaned[0]);
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : 0;
}

const KNOWN_COLUMN_PATTERNS: { field: Exclude<keyof FleetCustomerRow, 'id' | 'normalizedCustomer' | 'normalizedReg' | 'normalizedChassis' | 'extra'>; patterns: RegExp[] }[] = [
  {
    field: 'customerName',
    patterns: [
      /^fleet\s*(?:customer)?\s*name$/,
      /^company\s*name$/,
      /^customer\s*name$/,
      /^client\s*name$/,
      /^party\s*name$/,
      /^organization$/,
      /^org\s*name$/,
      /^account\s*name$/,
      /^fleet$/,
      /^company$/,
      /^customer$/,
      /^client$/,
      /^party$/,
      /^owner\s*name$/,
      /^name$/,
    ],
  },
  {
    field: 'vehRegNo',
    patterns: [
      /^veh\s*reg\s*nos?$/,
      /^vehicle\s*reg\s*nos?$/,
      /^veh\s*reg\s*number$/,
      /^vehicle\s*reg\s*number$/,
      /^vehicle\s*reg$/,
      /^veh\s*reg$/,
      /^reg\s*nos?$/,
      /^reg\s*number$/,
      /^veh(?:icle)?\s*registration\s*(?:nos?|number)?$/,
      /^registration\s*(?:nos?|number)?$/,
      /^vehicle\s*(?:nos?|number)$/,
      /^truck\s*(?:nos?|number)$/,
      /^reg$/,
    ],
  },
  {
    field: 'chassisNo',
    patterns: [/^chassis\s*(?:no|number)?$/, /^vin$/],
  },
  {
    field: 'engineNo',
    patterns: [/^engine\s*(?:no|number)?$/],
  },
  {
    field: 'model',
    patterns: [/^vehicle\s*model$/, /^veh\s*model$/, /^model\s*name$/, /^model$/],
  },
  {
    field: 'fleetSize',
    patterns: [
      /^fleet\s*size$/,
      /^total\s*veh(?:icles?)?$/,
      /^total\s*fleet$/,
      /^no\s*of\s*veh(?:icles?)?$/,
      /^no\s*of\s*trucks?$/,
      /^vehicle\s*count$/,
      /^total\s*units?$/,
      /^total\s*trucks?$/,
      /^total\s*nos?$/,
      /^total\s*qty$/,
      /^units?$/,
      /^qty$/,
      /^count$/,
      /^total$/,
    ],
  },
  {
    field: 'contactPerson',
    patterns: [
      /^contact\s*person$/,
      /^contact\s*name$/,
      /^focal\s*person$/,
      /^key\s*person$/,
      /^incharge$/,
      /^in\s*charge$/,
      /^manager$/,
      /^representative$/,
      /^owner$/,
    ],
  },
  {
    field: 'phone',
    patterns: [
      /^(?:contact|cantact)\s*(?:no|number)$/,
      /^mobile\s*(?:no|number)?$/,
      /^phone\s*(?:no|number)?$/,
      /^cell\s*(?:no|number)?$/,
      /^tel(?:ephone)?$/,
      /^hotline$/,
      /^whatsapp$/,
      /^(?:contact|cantact)$/,
    ],
  },
  {
    field: 'email',
    patterns: [/^e\s*mail(?:\s*address)?$/, /^mail$/],
  },
  {
    field: 'address',
    patterns: [
      /^address$/,
      /^office\s*address$/,
      /^location$/,
      /^area$/,
      /^zone$/,
      /^region$/,
      /^district$/,
      /^city$/,
      /^branch$/,
      /^territory$/,
    ],
  },
  {
    field: 'category',
    patterns: [
      /^fleet\s*(?:type|category|segment)$/,
      /^customer\s*(?:type|category|segment)$/,
      /^category$/,
      /^segment$/,
      /^tier$/,
      /^grade$/,
      /^type$/,
      /^group$/,
      /^business\s*type$/,
    ],
  },
  {
    field: 'status',
    patterns: [/^status$/, /^contract\s*status$/, /^active$/, /^agreement\s*status$/],
  },
  {
    field: 'notes',
    patterns: [/^remarks?$/, /^notes?$/, /^comments?$/, /^description$/],
  },
];

const IGNORE_HEADER_PATTERNS = [/^sl(?:\s*no)?$/, /^s\s*n$/, /^serial$/, /^no$/, /^#$/];

function detectHeaderRowIndex(rows: string[][]): number {
  const maxScan = Math.min(rows.length, 10);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const cells = rows[r] ?? [];
    let nonEmpty = 0;
    let matches = 0;
    for (const raw of cells) {
      const h = normalizeHeader(String(raw ?? ''));
      if (!h) continue;
      nonEmpty += 1;
      for (const spec of KNOWN_COLUMN_PATTERNS) {
        if (spec.patterns.some((p) => p.test(h))) {
          matches += 1;
          break;
        }
      }
    }
    const score = matches * 4 + Math.min(nonEmpty, 8);
    if (nonEmpty >= 2 && score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  return bestIdx;
}

function columnIndexToLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function matchKnownField(label: string): string | null {
  const norm = normalizeHeader(label);
  if (!norm) return null;
  for (const spec of KNOWN_COLUMN_PATTERNS) {
    if (spec.patterns.some((p) => p.test(norm))) {
      return spec.field;
    }
  }
  return null;
}

function isTransposedFleetSheet(rawRows: string[][]): boolean {
  if (rawRows.length < 2) return false;
  const maxCols = rawRows.reduce((m, row) => Math.max(m, row?.length ?? 0), 0);
  if (maxCols < 2) return false;

  // In a standard row-oriented sheet, Row 1 column B/C are field headers (e.g. "Total Vehicle", "Contact").
  // In a transposed column-oriented sheet, Column A holds field labels while Row 1 columns B+ hold customer names.
  const firstNonEmptyRow = rawRows.find((r) => (r ?? []).some((c) => String(c ?? '').trim() !== ''));
  if (firstNonEmptyRow) {
    const rowHeaderMatches = firstNonEmptyRow.slice(1, 6).filter((cell) => {
      const f = matchKnownField(String(cell ?? '').trim());
      return Boolean(f && f !== 'customerName');
    }).length;
    if (rowHeaderMatches >= 2) {
      return false;
    }
  }

  let hasCustomerNameLabel = false;
  let otherMetadataLabels = 0;
  let numericSerialRows = 0;

  const scanLimit = Math.min(rawRows.length, 40);
  for (let r = 0; r < scanLimit; r++) {
    const label = String(rawRows[r]?.[0] ?? '').trim();
    if (!label) continue;
    if (/^\d+$/.test(label)) {
      numericSerialRows += 1;
      continue;
    }
    const matched = matchKnownField(label);
    if (matched === 'customerName') {
      hasCustomerNameLabel = true;
    } else if (matched && matched !== 'vehRegNo') {
      otherMetadataLabels += 1;
    }
  }

  return hasCustomerNameLabel && (otherMetadataLabels >= 1 || numericSerialRows >= 2);
}

function parseTransposedFleetCustomerTab(rawRows: string[][], tabName: string): ParsedFleetCustomers {
  const maxCols = rawRows.reduce((m, row) => Math.max(m, row?.length ?? 0), 0);
  const labelToRowIdx = new Map<string, number>();
  const vehicleRowIndices: number[] = [];
  const extraLabelRows: { rowIdx: number; label: string }[] = [];
  const headers: string[] = [];

  for (let r = 0; r < rawRows.length; r++) {
    const rawLabel = String(rawRows[r]?.[0] ?? '').trim();
    if (!rawLabel) {
      // Blank label row underneath metadata that contains vehicle reg numbers
      const hasReg = (rawRows[r] ?? [])
        .slice(1)
        .some((cell) => isLikelyStandaloneReg(String(cell ?? '').trim()));
      if (hasReg) {
        vehicleRowIndices.push(r);
      }
      continue;
    }

    if (/^\d+$/.test(rawLabel)) {
      vehicleRowIndices.push(r);
      continue;
    }

    headers.push(rawLabel);
    const matched = matchKnownField(rawLabel);
    if (matched === 'vehRegNo' || isVehicleColumnHeader(rawLabel)) {
      vehicleRowIndices.push(r);
    } else if (matched && !labelToRowIdx.has(matched)) {
      labelToRowIdx.set(matched, r);
    } else if (!IGNORE_HEADER_PATTERNS.some((p) => p.test(normalizeHeader(rawLabel)))) {
      if (extraLabelRows.length < 20) {
        extraLabelRows.push({ rowIdx: r, label: rawLabel });
      }
    }
  }

  const getCell = (field: string, col: number): string => {
    const rowIdx = labelToRowIdx.get(field);
    if (rowIdx === undefined) return '';
    return String(rawRows[rowIdx]?.[col] ?? '').trim();
  };

  const rows: FleetCustomerRow[] = [];
  let hasVehicleColumns = false;
  let seq = 0;

  for (let col = 1; col < maxCols; col++) {
    let customerName = getCell('customerName', col);
    const fleetSize = parseFleetSize(getCell('fleetSize', col));
    const contactPerson = getCell('contactPerson', col);
    const phone = getCell('phone', col);
    const email = getCell('email', col);
    const address = getCell('address', col);
    const category = getCell('category', col);
    const status = getCell('status', col);
    const notes = getCell('notes', col);
    const model = getCell('model', col);
    const chassisNo = getCell('chassisNo', col);
    const engineNo = getCell('engineNo', col);

    const extra: Record<string, string> = {};
    for (const er of extraLabelRows) {
      const val = String(rawRows[er.rowIdx]?.[col] ?? '').trim();
      if (val) extra[er.label] = val;
    }

    const vehicleNumbers: string[] = [];
    for (const vr of vehicleRowIndices) {
      const rawCell = String(rawRows[vr]?.[col] ?? '').trim();
      if (!rawCell) continue;
      const parts = splitMultiVehicleText(rawCell);
      for (const p of parts) {
        if (p && !IGNORE_REG_TOKENS.has(p.toLowerCase())) {
          vehicleNumbers.push(p);
        }
      }
    }

    if (
      !customerName &&
      vehicleNumbers.length === 0 &&
      !phone &&
      !email &&
      !contactPerson &&
      !address &&
      Object.keys(extra).length === 0
    ) {
      continue;
    }

    if (!customerName) {
      customerName = `Unnamed Fleet (Col ${columnIndexToLetter(col)})`;
    }

    const normalizedCustomer = normalizeCompanyName(customerName);

    if (vehicleNumbers.length > 0) {
      hasVehicleColumns = true;
      for (const vehRegNo of vehicleNumbers) {
        seq += 1;
        rows.push({
          id: `fleet_c${col}_${seq}`,
          customerName,
          normalizedCustomer,
          vehRegNo,
          normalizedReg: normalizeFleetKey(vehRegNo),
          chassisNo,
          normalizedChassis: normalizeFleetKey(chassisNo),
          engineNo,
          model,
          fleetSize,
          contactPerson,
          phone,
          email,
          address,
          category,
          status,
          notes,
          extra,
        });
      }
    } else {
      seq += 1;
      rows.push({
        id: `fleet_c${col}_${seq}`,
        customerName,
        normalizedCustomer,
        vehRegNo: '',
        normalizedReg: '',
        chassisNo,
        normalizedChassis: normalizeFleetKey(chassisNo),
        engineNo,
        model,
        fleetSize,
        contactPerson,
        phone,
        email,
        address,
        category,
        status,
        notes,
        extra,
      });
    }
  }

  return {
    rows,
    extraHeaders: extraLabelRows.map((c) => c.label),
    hasVehicleColumns,
    headerStatus: {
      tabName,
      headers: headers.slice(0, 40),
      rowCount: rows.length,
      missingColumns: labelToRowIdx.has('customerName') ? [] : ['Customer Name'],
    },
  };
}

export function parseFleetCustomerTab(rawRows: string[][], tabName: string): ParsedFleetCustomers {
  if (!rawRows || rawRows.length === 0) {
    return {
      rows: [],
      extraHeaders: [],
      hasVehicleColumns: false,
      headerStatus: { tabName, headers: [], rowCount: 0, missingColumns: ['Fleet / Customer Name'] },
    };
  }

  if (isTransposedFleetSheet(rawRows)) {
    return parseTransposedFleetCustomerTab(rawRows, tabName);
  }

  const headerIdx = detectHeaderRowIndex(rawRows);
  const rawHeaderRow = (rawRows[headerIdx] ?? []).map((c) => String(c ?? '').trim());

  const headers: string[] = [];
  const colToField = new Map<number, string>();
  const usedFields = new Set<string>();
  const extraColumns: { index: number; label: string }[] = [];
  const extraVehicleColIndices: number[] = [];

  let prevWasVehRegCol = false;
  const maxCols = rawRows.reduce((max, row) => Math.max(max, row?.length ?? 0), rawHeaderRow.length);

  for (let idx = 0; idx < maxCols; idx++) {
    const label = String(rawHeaderRow[idx] ?? '').trim();
    if (!label) {
      // Handle merged "Veh Reg No" header cells spanning multiple columns
      if (prevWasVehRegCol) {
        extraVehicleColIndices.push(idx);
      }
      continue;
    }

    headers.push(label);
    const norm = normalizeHeader(label);
    if (!norm) {
      prevWasVehRegCol = false;
      continue;
    }

    if (IGNORE_HEADER_PATTERNS.some((p) => p.test(norm))) {
      prevWasVehRegCol = false;
      continue;
    }

    let matchedField: string | null = null;
    for (const spec of KNOWN_COLUMN_PATTERNS) {
      if (usedFields.has(spec.field)) continue;
      if (spec.patterns.some((p) => p.test(norm))) {
        matchedField = spec.field;
        usedFields.add(spec.field);
        break;
      }
    }

    if (matchedField) {
      colToField.set(idx, matchedField);
      prevWasVehRegCol = matchedField === 'vehRegNo';
    } else if (isVehicleColumnHeader(label)) {
      extraVehicleColIndices.push(idx);
      prevWasVehRegCol = true;
    } else {
      prevWasVehRegCol = false;
      if (extraColumns.length < 20) {
        extraColumns.push({ index: idx, label });
      }
    }
  }

  // Fallback: if no explicit customerName column matched, use first non-SL text column
  if (!usedFields.has('customerName')) {
    const firstUseful = rawHeaderRow.findIndex((rawLabel) => {
      const norm = normalizeHeader(rawLabel);
      return Boolean(norm) && !IGNORE_HEADER_PATTERNS.some((p) => p.test(norm));
    });
    if (firstUseful >= 0 && !colToField.has(firstUseful)) {
      colToField.set(firstUseful, 'customerName');
      usedFields.add('customerName');
      const idxInExtra = extraColumns.findIndex((c) => c.index === firstUseful);
      if (idxInExtra >= 0) extraColumns.splice(idxInExtra, 1);
    }
  }

  const rows: FleetCustomerRow[] = [];
  let hasVehicleColumns = false;
  let lastSeenCustomerName = '';

  for (let r = headerIdx + 1; r < rawRows.length; r++) {
    const cells = rawRows[r] ?? [];
    const hasAnyValue = cells.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const getVal = (field: string): string => {
      for (const [colIdx, mapped] of colToField.entries()) {
        if (mapped === field) {
          return String(cells[colIdx] ?? '').trim();
        }
      }
      return '';
    };

    let customerName = getVal('customerName');
    const primaryVehRegNo = getVal('vehRegNo');
    const combinedRegParts: string[] = [];
    if (primaryVehRegNo) {
      combinedRegParts.push(primaryVehRegNo);
    }
    for (const vIdx of extraVehicleColIndices) {
      const val = String(cells[vIdx] ?? '').trim();
      if (val && !IGNORE_REG_TOKENS.has(val.toLowerCase())) {
        combinedRegParts.push(val);
      }
    }
    const vehRegNo = combinedRegParts.join('\n');
    const chassisNo = getVal('chassisNo');
    const engineNo = getVal('engineNo');
    const model = getVal('model');
    const fleetSize = parseFleetSize(getVal('fleetSize'));
    const contactPerson = getVal('contactPerson');
    const phone = getVal('phone');
    const email = getVal('email');
    const address = getVal('address');
    const category = getVal('category');
    const status = getVal('status');
    const notes = getVal('notes');

    const extra: Record<string, string> = {};
    let extraHasVehicleReg = false;
    for (const col of extraColumns) {
      const val = String(cells[col.index] ?? '').trim();
      if (val) {
        extra[col.label] = val;
        if (isVehicleColumnHeader(col.label) || isLikelyStandaloneReg(val)) {
          extraHasVehicleReg = true;
        }
      }
    }

    // Handle merged/blank-down customer name cells in vehicle-roster sheets
    if (
      !customerName &&
      (vehRegNo || chassisNo || engineNo || model || extraHasVehicleReg) &&
      lastSeenCustomerName
    ) {
      customerName = lastSeenCustomerName;
    } else if (customerName && !/^(?:grand\s*)?total$/i.test(customerName.trim())) {
      lastSeenCustomerName = customerName;
    }

    if (
      !customerName &&
      !vehRegNo &&
      !chassisNo &&
      !engineNo &&
      !phone &&
      Object.keys(extra).length === 0
    ) {
      continue;
    }

    if (vehRegNo || chassisNo || engineNo) {
      hasVehicleColumns = true;
    }

    const finalName = customerName || (vehRegNo ? `Vehicle ${vehRegNo.split(/[\r\n,]+/)[0]}` : 'Unnamed Fleet');

    rows.push({
      id: `fleet_${r}`,
      customerName: finalName,
      normalizedCustomer: normalizeCompanyName(finalName),
      vehRegNo,
      normalizedReg: normalizeFleetKey(vehRegNo),
      chassisNo,
      normalizedChassis: normalizeFleetKey(chassisNo),
      engineNo,
      model,
      fleetSize,
      contactPerson,
      phone,
      email,
      address,
      category,
      status,
      notes,
      extra,
    });
  }

  return {
    rows,
    extraHeaders: extraColumns.map((c) => c.label),
    hasVehicleColumns,
    headerStatus: {
      tabName,
      headers: headers.slice(0, 40),
      rowCount: rows.length,
      missingColumns: usedFields.has('customerName') ? [] : ['Fleet / Customer Name'],
    },
  };
}

export function buildFleetReport(
  parsed: ParsedFleetCustomers | null,
  vehicleReport: VehicleReport | null
): FleetReport | null {
  if (!parsed || parsed.rows.length === 0) return null;

  const vehiclesByReg = new Map<string, VehicleProfile>();
  const vehiclesByCanonicalReg = new Map<string, VehicleProfile>();
  const vehiclesByChassis = new Map<string, VehicleProfile>();
  const vehiclesByEngine = new Map<string, VehicleProfile>();
  const vehiclesByCustomer = new Map<string, VehicleProfile[]>();
  const vehiclesByCustomerLoose = new Map<string, VehicleProfile[]>();

  if (vehicleReport) {
    for (const v of vehicleReport.vehicles) {
      const regKey = normalizeFleetKey(v.vehRegNo);
      if (regKey && !vehiclesByReg.has(regKey)) {
        vehiclesByReg.set(regKey, v);
      }
      const canonKey = canonicalRegKey(v.vehRegNo);
      if (canonKey && !vehiclesByCanonicalReg.has(canonKey)) {
        vehiclesByCanonicalReg.set(canonKey, v);
      }
      const chKey = normalizeFleetKey(v.chassisNo);
      if (chKey && !vehiclesByChassis.has(chKey)) {
        vehiclesByChassis.set(chKey, v);
      }
      const enKey = normalizeFleetKey(v.engineNo);
      if (enKey && !vehiclesByEngine.has(enKey)) {
        vehiclesByEngine.set(enKey, v);
      }
      const custKey = normalizeCompanyName(v.customerName);
      if (custKey) {
        const arr = vehiclesByCustomer.get(custKey) ?? [];
        arr.push(v);
        vehiclesByCustomer.set(custKey, arr);
      }
      const looseKey = normalizeCompanyMatchKey(v.customerName);
      if (looseKey) {
        const arr = vehiclesByCustomerLoose.get(looseKey) ?? [];
        arr.push(v);
        vehiclesByCustomerLoose.set(looseKey, arr);
      }
    }
  }

  const companyMap = new Map<
    string,
    {
      key: string;
      customerName: string;
      contactPerson: string;
      phone: string;
      email: string;
      address: string;
      category: string;
      status: string;
      notes: string;
      extra: Record<string, string>;
      rows: FleetCustomerRow[];
      vehicleEntries: FleetVehicleEntry[];
      seenSheetVehicleKeys: Set<string>;
      sheetVehicleKeysFromRows: Set<string>;
      maxDeclaredFleetSize: number;
      matchedVehicleMap: Map<string, VehicleProfile>;
      modelCounts: Map<string, number>;
    }
  >();

  const vehicleKeyToFleet = new Map<string, string>();
  const rowToMatchedVehicle = new Map<string, VehicleProfile>();
  const rowToVehicleStats = new Map<string, { total: number; matched: number }>();
  const rowToFleetName = new Map<string, string>();

  const matchVehicleByIdentifiers = (
    regRaw: string,
    chassisRaw: string,
    engineRaw: string
  ): VehicleProfile | undefined => {
    const regKey = normalizeFleetKey(regRaw);
    if (regKey) {
      const exact = vehiclesByReg.get(regKey);
      if (exact) return exact;
      const canon = canonicalRegKey(regRaw);
      if (canon) {
        const byCanon = vehiclesByCanonicalReg.get(canon);
        if (byCanon) return byCanon;
      }
    }
    const chKey = normalizeFleetKey(chassisRaw);
    if (chKey) {
      const byCh = vehiclesByChassis.get(chKey);
      if (byCh) return byCh;
    }
    const enKey = normalizeFleetKey(engineRaw);
    if (enKey) {
      const byEn = vehiclesByEngine.get(enKey);
      if (byEn) return byEn;
    }
    return undefined;
  };

  for (const row of parsed.rows) {
    const key = row.normalizedCustomer || normalizeFleetKey(row.customerName) || row.id;
    let bucket = companyMap.get(key);
    if (!bucket) {
      bucket = {
        key,
        customerName: row.customerName,
        contactPerson: '',
        phone: '',
        email: '',
        address: '',
        category: '',
        status: '',
        notes: '',
        extra: {},
        rows: [],
        vehicleEntries: [],
        seenSheetVehicleKeys: new Set<string>(),
        sheetVehicleKeysFromRows: new Set<string>(),
        maxDeclaredFleetSize: 0,
        matchedVehicleMap: new Map<string, VehicleProfile>(),
        modelCounts: new Map<string, number>(),
      };
      companyMap.set(key, bucket);
    }

    bucket.rows.push(row);
    rowToFleetName.set(row.id, bucket.customerName);

    if (!bucket.contactPerson && row.contactPerson) bucket.contactPerson = row.contactPerson;
    if (!bucket.phone && row.phone) bucket.phone = row.phone;
    if (!bucket.email && row.email) bucket.email = row.email;
    if (!bucket.address && row.address) bucket.address = row.address;
    if (!bucket.category && row.category) bucket.category = row.category;
    if (!bucket.status && row.status) bucket.status = row.status;
    if (!bucket.notes && row.notes) bucket.notes = row.notes;
    for (const [k, v] of Object.entries(row.extra)) {
      if (v && !bucket.extra[k]) bucket.extra[k] = v;
    }

    if (row.fleetSize > bucket.maxDeclaredFleetSize) {
      bucket.maxDeclaredFleetSize = row.fleetSize;
    } else {
      for (const [k, v] of Object.entries(row.extra)) {
        if (
          /^(?:total|total\s*veh(?:icles?)?|total\s*fleet|fleet\s*size|total\s*units?|total\s*trucks?|total\s*qty|total\s*nos?|count)$/i.test(
            k.trim()
          )
        ) {
          const parsedTotal = parseFleetSize(v);
          if (parsedTotal > bucket.maxDeclaredFleetSize) {
            bucket.maxDeclaredFleetSize = parsedTotal;
          }
        }
      }
    }

    if (row.model) {
      bucket.modelCounts.set(row.model, (bucket.modelCounts.get(row.model) ?? 0) + 1);
    }

    // Extract ALL vehicle numbers from this row (single reg, multi-vehicle cell, or extra/merged reg columns)
    const regTokens = extractRowVehicleTokens(row);
    let rowMatchedCount = 0;
    let firstMatched: VehicleProfile | undefined;

    if (regTokens.length > 0) {
      regTokens.forEach((regToken, tokenIdx) => {
        const useChassis = regTokens.length === 1 ? row.chassisNo : '';
        const useEngine = regTokens.length === 1 ? row.engineNo : '';
        const matched = matchVehicleByIdentifiers(regToken, useChassis, useEngine);
        const dedupKey = canonicalRegKey(regToken) || normalizeFleetKey(regToken) || `raw:${regToken.toLowerCase()}`;
        const isDuplicateReg = bucket!.seenSheetVehicleKeys.has(dedupKey);
        bucket!.seenSheetVehicleKeys.add(dedupKey);

        if (matched) {
          rowMatchedCount += 1;
          if (!firstMatched) firstMatched = matched;
          bucket!.matchedVehicleMap.set(matched.vehicleKey, matched);
          bucket!.sheetVehicleKeysFromRows.add(matched.vehicleKey);
          vehicleKeyToFleet.set(matched.vehicleKey, bucket!.customerName);
        }

        bucket!.vehicleEntries.push({
          id: `${row.id}_v${tokenIdx}`,
          rowId: row.id,
          vehRegNo: regToken,
          chassisNo: useChassis || matched?.chassisNo || '',
          engineNo: useEngine || matched?.engineNo || '',
          model: (regTokens.length === 1 ? row.model : '') || matched?.model || row.model || '',
          notes: regTokens.length === 1 ? row.notes : '',
          extra: regTokens.length === 1 ? row.extra : {},
          matchedVehicle: matched,
          isDuplicateReg,
        });
      });

      rowToVehicleStats.set(row.id, { total: regTokens.length, matched: rowMatchedCount });
    } else if (row.chassisNo || row.engineNo) {
      const matched = matchVehicleByIdentifiers('', row.chassisNo, row.engineNo);
      const dedupKey = row.normalizedChassis
        ? `ch:${row.normalizedChassis}`
        : `en:${normalizeFleetKey(row.engineNo)}`;
      const isDuplicateReg = bucket.seenSheetVehicleKeys.has(dedupKey);
      bucket.seenSheetVehicleKeys.add(dedupKey);

      if (matched) {
        rowMatchedCount = 1;
        firstMatched = matched;
        bucket.matchedVehicleMap.set(matched.vehicleKey, matched);
        bucket.sheetVehicleKeysFromRows.add(matched.vehicleKey);
        vehicleKeyToFleet.set(matched.vehicleKey, bucket.customerName);
      }

      bucket.vehicleEntries.push({
        id: `${row.id}_v0`,
        rowId: row.id,
        vehRegNo: matched?.vehRegNo || '',
        chassisNo: row.chassisNo || matched?.chassisNo || '',
        engineNo: row.engineNo || matched?.engineNo || '',
        model: row.model || matched?.model || '',
        notes: row.notes,
        extra: row.extra,
        matchedVehicle: matched,
        isDuplicateReg,
      });

      rowToVehicleStats.set(row.id, { total: 1, matched: rowMatchedCount });
    }

    if (firstMatched) {
      rowToMatchedVehicle.set(row.id, firstMatched);
    }
  }

  // Also link vehicles by Customer Name when matching fleet companies
  if (vehicleReport) {
    for (const bucket of companyMap.values()) {
      const custNorm = normalizeCompanyName(bucket.customerName);
      if (!custNorm) continue;

      const exactMatches = vehiclesByCustomer.get(custNorm) ?? [];
      for (const v of exactMatches) {
        if (!bucket.matchedVehicleMap.has(v.vehicleKey)) {
          bucket.matchedVehicleMap.set(v.vehicleKey, v);
          if (!vehicleKeyToFleet.has(v.vehicleKey)) {
            vehicleKeyToFleet.set(v.vehicleKey, bucket.customerName);
          }
        }
      }

      const looseNorm = normalizeCompanyMatchKey(bucket.customerName);
      if (looseNorm && looseNorm.length >= 4) {
        const looseMatches = vehiclesByCustomerLoose.get(looseNorm) ?? [];
        for (const v of looseMatches) {
          if (!bucket.matchedVehicleMap.has(v.vehicleKey)) {
            bucket.matchedVehicleMap.set(v.vehicleKey, v);
            if (!vehicleKeyToFleet.has(v.vehicleKey)) {
              vehicleKeyToFleet.set(v.vehicleKey, bucket.customerName);
            }
          }
        }
      }

      // If no exact/loose match and no vehicle-level sheet rows, try safe substring match for distinctive company names (>= 6 chars)
      if (bucket.matchedVehicleMap.size === 0 && bucket.vehicleEntries.length === 0 && custNorm.length >= 6) {
        for (const [vCustKey, vList] of vehiclesByCustomer.entries()) {
          if (vCustKey.includes(custNorm) || (vCustKey.length >= 6 && custNorm.includes(vCustKey))) {
            for (const v of vList) {
              bucket.matchedVehicleMap.set(v.vehicleKey, v);
              if (!vehicleKeyToFleet.has(v.vehicleKey)) {
                vehicleKeyToFleet.set(v.vehicleKey, bucket.customerName);
              }
            }
          }
        }
      }
    }
  }

  const companies: FleetCompanySummary[] = [];
  const catCount = new Map<string, number>();
  const statusCount = new Map<string, number>();

  let totalDeclaredVehicles = 0;
  let totalMatchedVehicles = 0;
  let visitedCompanies = 0;
  let totalJobCards = 0;
  let totalOpenJobCards = 0;
  let totalSpendAmt = 0;

  for (const bucket of companyMap.values()) {
    const matchedVehicles = Array.from(bucket.matchedVehicleMap.values());
    const extraWorkshopVehicles = matchedVehicles.filter(
      (v) => !bucket.sheetVehicleKeysFromRows.has(v.vehicleKey)
    );
    const jcMap = new Map<string, VehicleJobCardRecord>();

    for (const v of matchedVehicles) {
      if (v.model && !bucket.modelCounts.has(v.model)) {
        bucket.modelCounts.set(v.model, 1);
      }
      for (const jc of v.jobCards) {
        const jcKey = jc.normalizedJobCard || jc.jobCardNo;
        if (!jcMap.has(jcKey)) {
          jcMap.set(jcKey, jc);
        }
      }
    }

    const matchedJobCards = Array.from(jcMap.values()).sort((a, b) =>
      (b.isoDate || '').localeCompare(a.isoDate || '')
    );

    let openJobCards = 0;
    let closedJobCards = 0;
    let totalLabourAmt = 0;
    let totalSpareAmt = 0;
    let lastVisitIso = '';
    let lastVisitDate = '';

    for (const jc of matchedJobCards) {
      if (jc.isClosed) closedJobCards += 1;
      else openJobCards += 1;
      totalLabourAmt += jc.labourAmt;
      totalSpareAmt += jc.spareAmt;
      if ((jc.isoDate || '') > lastVisitIso) {
        lastVisitIso = jc.isoDate || '';
        lastVisitDate = jc.jobDate || jc.isoDate || '';
      }
    }

    // Count EVERY vehicle listed in the sheet rows (including duplicates transparently)
    const sheetVehicleCount = bucket.vehicleEntries.length;
    const uniqueSheetVehicleCount = bucket.seenSheetVehicleKeys.size;
    const declaredFleetSize = Math.max(
      bucket.maxDeclaredFleetSize,
      sheetVehicleCount,
      matchedVehicles.length
    );

    const companySpend = totalLabourAmt + totalSpareAmt;
    if (matchedJobCards.length > 0) visitedCompanies += 1;

    totalDeclaredVehicles += declaredFleetSize;
    totalMatchedVehicles += matchedVehicles.length;
    totalJobCards += matchedJobCards.length;
    totalOpenJobCards += openJobCards;
    totalSpendAmt += companySpend;

    const catLabel = bucket.category || 'Uncategorized';
    catCount.set(catLabel, (catCount.get(catLabel) ?? 0) + 1);
    const stLabel = bucket.status || 'Active';
    statusCount.set(stLabel, (statusCount.get(stLabel) ?? 0) + 1);

    const models = Array.from(bucket.modelCounts.entries())
      .map(([model, count]) => ({ model, count }))
      .sort((a, b) => b.count - a.count);

    companies.push({
      key: bucket.key,
      customerName: bucket.customerName,
      contactPerson: bucket.contactPerson,
      phone: bucket.phone,
      email: bucket.email,
      address: bucket.address,
      category: bucket.category,
      status: bucket.status,
      notes: bucket.notes,
      extra: bucket.extra,
      rows: bucket.rows,
      vehicleEntries: bucket.vehicleEntries,
      sheetVehicleCount,
      uniqueSheetVehicleCount,
      declaredFleetSize,
      matchedVehicles,
      extraWorkshopVehicles,
      matchedJobCards,
      totalVisits: matchedJobCards.length,
      openJobCards,
      closedJobCards,
      totalLabourAmt,
      totalSpareAmt,
      totalSpendAmt: companySpend,
      lastVisitIso,
      lastVisitDate,
      models,
    });
  }

  companies.sort((a, b) => {
    if (b.totalSpendAmt !== a.totalSpendAmt) return b.totalSpendAmt - a.totalSpendAmt;
    if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
    if (b.declaredFleetSize !== a.declaredFleetSize) return b.declaredFleetSize - a.declaredFleetSize;
    return a.customerName.localeCompare(b.customerName);
  });

  const toFacets = (m: Map<string, number>): FleetFacetItem[] =>
    Array.from(m.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);

  return {
    tabName: parsed.headerStatus.tabName || 'Fleet Customer',
    hasVehicleColumns: parsed.hasVehicleColumns,
    extraHeaders: parsed.extraHeaders,
    rows: parsed.rows,
    companies,
    vehicleKeyToFleet,
    rowToMatchedVehicle,
    rowToVehicleStats,
    rowToFleetName,
    facets: {
      categories: toFacets(catCount),
      statuses: toFacets(statusCount),
    },
    kpis: {
      totalCompanies: companies.length,
      totalRows: parsed.rows.length,
      totalDeclaredVehicles,
      totalMatchedVehicles,
      visitedCompanies,
      totalJobCards,
      totalOpenJobCards,
      totalSpendAmt,
    },
  };
}

export function buildFleetCsv(companies: FleetCompanySummary[], extraHeaders: string[]): string {
  const header = [
    'Fleet / Customer Name',
    'Category',
    'Status',
    'Contact Person',
    'Phone',
    'Email',
    'Address',
    'Fleet Size',
    'Matched Workshop Vehicles',
    'Total Job Cards',
    'Open JCs',
    'Total Labour Amt',
    'Total Spare Amt',
    'Total Spend',
    'Last Visit Date',
    'Models',
    'Remarks',
    ...extraHeaders,
  ];
  const rows = companies.map((c) => [
    c.customerName,
    c.category,
    c.status,
    c.contactPerson,
    c.phone,
    c.email,
    c.address,
    c.declaredFleetSize,
    c.matchedVehicles.length,
    c.totalVisits,
    c.openJobCards,
    c.totalLabourAmt.toFixed(0),
    c.totalSpareAmt.toFixed(0),
    c.totalSpendAmt.toFixed(0),
    c.lastVisitDate,
    c.models.map((m) => m.model).join(', '),
    c.notes,
    ...extraHeaders.map((h) => c.extra[h] ?? ''),
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
