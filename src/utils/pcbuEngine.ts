import { normalizeCode, parseNumber } from './reportEngine';

export type PcbuTier = 'K' | 'L' | 'M';

export const PCBU_TIER_LABELS: Record<PcbuTier, string> = {
  K: 'Nano (Col K)',
  L: 'Indica Vista / Indigo / Tiago / Manza / Zest (Col L)',
  M: 'Nexon / Sumo / Hexa (Col M)',
};

export const PCBU_TIER_SHORT_LABELS: Record<PcbuTier, string> = {
  K: 'Nano',
  L: 'Indica / Indigo / Tiago / Manza / Zest',
  M: 'Nexon / Sumo / Hexa',
};

export interface PcbuPartRecord {
  itemCode: string;
  normalizedCode: string;
  models: string[];
  modelKeys: string[];
  description: string; // Col D (optional)
  serviceTag: string;  // Col E (e.g. "General Service")
  isGeneralService: boolean;
}

export interface PcbuLabourEntry {
  id: string;
  group: string;       // Col I
  description: string; // Col J
  rateK: number;       // Col K (Nano)
  rateL: number;       // Col L (Indica Vista, Indigo, Tiago, Manza, Zest)
  rateM: number;       // Col M (Nexon, Sumo, Hexa)
}

export interface ParsedPcbuData {
  tabName: string;
  partRecords: PcbuPartRecord[];
  codesByModel: Map<string, Set<string>>;
  serviceTagByCode: Map<string, string>;
  generalServiceCodesByModel: Map<string, Set<string>>;
  allGeneralServiceCodes: Set<string>;
  descriptionByCode: Map<string, string>;
  rawModels: { key: string; label: string }[];
  labourEntries: PcbuLabourEntry[];
  labourGroups: string[];
  partCount: number;
  labourCount: number;
}

const INVALID_CELL_TOKENS = new Set([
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
  'UNSPECIFIED',
]);

function isValidCell(raw: string | undefined): boolean {
  const t = (raw ?? '').trim();
  if (!t) return false;
  return !INVALID_CELL_TOKENS.has(t.toUpperCase());
}

export function normalizePcbuModelKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
}

/**
 * Determines which PCBU Labour Charge column (K, L, or M) applies to the selected model.
 * - Col K: TATA NANO GENX, TATA NANO GENX AMT, TATA NANO TWIST
 * - Col L: TATA Indica VISTA, TATA INDIGO CS GLX, TATA INDIGO eCS Family, TATA TIAGO XTA, TATA Manza, TATA VISTA, TATA ZEST
 * - Col M: TATA NEXON CR-Diesel, TATA NEXON TURBO-Petrol, TATA SUMO, TATA SUMO AMBULANCE, TATA HEXA XT
 */
export function detectPcbuTier(vehicleModel: string | undefined): PcbuTier | null {
  const upper = (vehicleModel ?? '').trim().toUpperCase();
  if (!upper) return null;

  if (/\bNANO\b/.test(upper)) return 'K';

  if (
    /\bINDICA\b/.test(upper) ||
    /\bINDIGO\b/.test(upper) ||
    /\bTIAGO\b/.test(upper) ||
    /\bMANZA\b/.test(upper) ||
    /\bVISTA\b/.test(upper) ||
    /\bZEST\b/.test(upper)
  ) {
    return 'L';
  }

  if (/\bNEXON\b/.test(upper) || /\bSUMO\b/.test(upper) || /\bHEXA\b/.test(upper)) {
    return 'M';
  }

  return null;
}

export function getPcbuRateForTier(entry: PcbuLabourEntry, tier: PcbuTier): number {
  if (tier === 'K') return entry.rateK;
  if (tier === 'L') return entry.rateL;
  return entry.rateM;
}

function parseRate(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return 0;
  const n = parseNumber(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Parses the "PCBU" (or "PCUB") sheet tab:
 * - Left side (Col A..E, indices 0..4):
 *     Col B = Model(s) separated by "/" (also handles "," / ";" / newline & merged cells)
 *     Col C = Item Code
 *     Col D = Description (optional)
 *     Col E = Special tag (e.g. "General Service")
 * - Right side (Col H..M, indices 7..12):
 *     Col I = Work Group
 *     Col J = Labour Description
 *     Col K = Nano rate
 *     Col L = Indica Vista / Indigo / Tiago / Manza / Zest rate
 *     Col M = Nexon / Sumo / Hexa rate
 */
export function parsePcbuTab(rows: string[][], tabName: string): ParsedPcbuData {
  const partRecords: PcbuPartRecord[] = [];
  const codesByModel = new Map<string, Set<string>>();
  const serviceTagByCode = new Map<string, string>();
  const generalServiceCodesByModel = new Map<string, Set<string>>();
  const allGeneralServiceCodes = new Set<string>();
  const descriptionByCode = new Map<string, string>();
  const labelByModelKey = new Map<string, string>();

  const labourEntries: PcbuLabourEntry[] = [];
  const labourGroupSet = new Set<string>();
  const labourGroups: string[] = [];

  if (rows.length === 0) {
    return {
      tabName,
      partRecords,
      codesByModel,
      serviceTagByCode,
      generalServiceCodesByModel,
      allGeneralServiceCodes,
      descriptionByCode,
      rawModels: [],
      labourEntries,
      labourGroups,
      partCount: 0,
      labourCount: 0,
    };
  }

  // Detect header rows independently for the Parts (A..E) and Labour (H..M) tables
  let partsStartRow = 0;
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const colB = (rows[r]?.[1] ?? '').trim().toLowerCase();
    const colC = (rows[r]?.[2] ?? '').trim().toLowerCase();
    if (/model|vehicle/.test(colB) || /item|part|code/.test(colC)) {
      partsStartRow = r + 1;
      break;
    }
  }

  let labourStartRow = 0;
  for (let r = 0; r < Math.min(rows.length, 8); r++) {
    const colI = (rows[r]?.[8] ?? '').trim().toLowerCase();
    const colJ = (rows[r]?.[9] ?? '').trim().toLowerCase();
    const colK = (rows[r]?.[10] ?? '').trim().toLowerCase();
    const colL = (rows[r]?.[11] ?? '').trim().toLowerCase();
    const colM = (rows[r]?.[12] ?? '').trim().toLowerCase();
    if (
      /group|category|system/.test(colI) ||
      /desc|discr|labour|labor|job|work/.test(colJ) ||
      /nano|vista|indigo|nexon|sumo|hexa|tiago|manza|zest/.test(`${colK} ${colL} ${colM}`)
    ) {
      labourStartRow = r + 1;
      break;
    }
  }

  // 1. Parse Spare Parts section (Col A..E)
  let lastModels: { key: string; label: string }[] = [];
  for (let r = partsStartRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row) {
      lastModels = [];
      continue;
    }

    const rawModel = (row[1] ?? '').trim();
    const rawCode = (row[2] ?? '').trim();
    const rawDesc = (row[3] ?? '').trim();
    const rawTag = (row[4] ?? '').trim();

    if (!rawModel && !rawCode) {
      lastModels = [];
      continue;
    }

    if (rawModel && isValidCell(rawModel)) {
      const splitModels = rawModel
        .split(/[/,;\n]+/)
        .map((m) => m.trim())
        .filter((m) => isValidCell(m));
      const parsedModels: { key: string; label: string }[] = [];
      const seen = new Set<string>();
      for (const m of splitModels) {
        const key = normalizePcbuModelKey(m);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        parsedModels.push({ key, label: m });
        if (!labelByModelKey.has(key)) {
          labelByModelKey.set(key, m);
        }
      }
      if (parsedModels.length > 0) {
        lastModels = parsedModels;
      }
    }

    if (!isValidCell(rawCode)) continue;
    const normCode = normalizeCode(rawCode);
    if (!normCode || normCode === '0') continue;

    const cleanDesc = isValidCell(rawDesc) ? rawDesc : '';
    const cleanTag = isValidCell(rawTag) ? rawTag : '';
    const isGeneralService = /general\s*serv/i.test(cleanTag);

    if (cleanDesc && !descriptionByCode.has(normCode)) {
      descriptionByCode.set(normCode, cleanDesc);
    }
    if (cleanTag) {
      const prev = serviceTagByCode.get(normCode);
      if (!prev || (!/general\s*serv/i.test(prev) && isGeneralService)) {
        serviceTagByCode.set(normCode, cleanTag);
      }
    }
    if (isGeneralService) {
      allGeneralServiceCodes.add(normCode);
    }

    const modelKeys = lastModels.map((m) => m.key);
    partRecords.push({
      itemCode: rawCode,
      normalizedCode: normCode,
      models: lastModels.map((m) => m.label),
      modelKeys,
      description: cleanDesc,
      serviceTag: cleanTag,
      isGeneralService,
    });

    for (const m of lastModels) {
      let set = codesByModel.get(m.key);
      if (!set) {
        set = new Set<string>();
        codesByModel.set(m.key, set);
      }
      set.add(normCode);

      if (isGeneralService) {
        let gSet = generalServiceCodesByModel.get(m.key);
        if (!gSet) {
          gSet = new Set<string>();
          generalServiceCodesByModel.set(m.key, gSet);
        }
        gSet.add(normCode);
      }
    }
  }

  // 2. Parse Labour Charges section (Col H..M)
  let lastGroup = '';
  for (let r = labourStartRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row) {
      lastGroup = '';
      continue;
    }

    const rawGroup = (row[8] ?? '').trim(); // Col I
    const rawDesc = (row[9] ?? '').trim();  // Col J
    const rawK = row[10];                   // Col K
    const rawL = row[11];                   // Col L
    const rawM = row[12];                   // Col M

    if (!rawGroup && !rawDesc && !rawK && !rawL && !rawM) {
      lastGroup = '';
      continue;
    }

    if (rawGroup && isValidCell(rawGroup)) {
      lastGroup = rawGroup;
    }

    if (!isValidCell(rawDesc)) continue;
    // Skip accidental repeated header row inside sheet body
    if (/^(job\s*)?desc(?:ription)?$/i.test(rawDesc) || /^labour\s*desc/i.test(rawDesc)) continue;

    const rateK = parseRate(rawK);
    const rateL = parseRate(rawL);
    const rateM = parseRate(rawM);

    // Keep rows with a real rate in at least one column
    if (rateK <= 0 && rateL <= 0 && rateM <= 0) continue;

    const group = lastGroup || 'General';
    if (!labourGroupSet.has(group)) {
      labourGroupSet.add(group);
      labourGroups.push(group);
    }

    labourEntries.push({
      id: `pcbu_lab_${r}_${labourEntries.length}`,
      group,
      description: rawDesc,
      rateK,
      rateL,
      rateM,
    });
  }

  const rawModels: { key: string; label: string }[] = [];
  for (const key of codesByModel.keys()) {
    rawModels.push({ key, label: labelByModelKey.get(key) ?? key });
  }

  return {
    tabName,
    partRecords,
    codesByModel,
    serviceTagByCode,
    generalServiceCodesByModel,
    allGeneralServiceCodes,
    descriptionByCode,
    rawModels,
    labourEntries,
    labourGroups,
    partCount: partRecords.length,
    labourCount: labourEntries.length,
  };
}

export interface PcbuModelMatch {
  tier: PcbuTier | null;
  itemCodes: Set<string> | null;
  generalServiceCodes: Set<string> | null;
  matchedModelLabels: string[];
  isPcbuVehicle: boolean;
}

const PCBU_FAMILY_KEYWORDS = [
  'NANO',
  'INDICA',
  'INDIGO',
  'TIAGO',
  'MANZA',
  'VISTA',
  'ZEST',
  'NEXON',
  'SUMO',
  'HEXA',
];

/**
 * Matches the selected vehicle model against the PCBU sheet's Col B models and K/L/M tiers.
 */
export function getPcbuModelMatch(
  pcbu: ParsedPcbuData | null,
  vehicleModel: string
): PcbuModelMatch {
  const tier = detectPcbuTier(vehicleModel);
  if (!pcbu) {
    return {
      tier,
      itemCodes: null,
      generalServiceCodes: null,
      matchedModelLabels: [],
      isPcbuVehicle: tier !== null,
    };
  }

  const trimmed = vehicleModel.trim();
  const targetKey = normalizePcbuModelKey(trimmed);
  if (!targetKey) {
    return {
      tier,
      itemCodes: null,
      generalServiceCodes: null,
      matchedModelLabels: [],
      isPcbuVehicle: false,
    };
  }

  const matchedKeys = new Set<string>();

  // 1. Exact match
  if (pcbu.codesByModel.has(targetKey)) {
    matchedKeys.add(targetKey);
  }

  // 2. Family / stripped match (e.g. "TATA INDIGO eCS Family" <-> "TATA Indigo eCS 1.4")
  if (matchedKeys.size === 0) {
    const cleanTarget = targetKey.replace(/^TATA/, '').replace(/FAMILY$/, '');
    let bestLen = 0;
    const candidates: string[] = [];
    for (const m of pcbu.rawModels) {
      const cleanSheet = m.key.replace(/^TATA/, '').replace(/FAMILY$/, '');
      if (cleanSheet.length < 4 || cleanTarget.length < 4) continue;
      if (
        m.key.includes(targetKey) ||
        targetKey.includes(m.key) ||
        cleanSheet.includes(cleanTarget) ||
        cleanTarget.includes(cleanSheet)
      ) {
        const score = Math.min(cleanSheet.length, cleanTarget.length);
        if (score > bestLen) {
          bestLen = score;
          candidates.length = 0;
          candidates.push(m.key);
        } else if (score === bestLen) {
          candidates.push(m.key);
        }
      }
    }
    for (const k of candidates) matchedKeys.add(k);
  }

  // 3. Sub-brand keyword match (e.g. "INDIGO", "NANO", "SUMO", "NEXON", "VISTA", "HEXA")
  if (matchedKeys.size === 0) {
    const upperTarget = trimmed.toUpperCase();
    const matchedBrand = PCBU_FAMILY_KEYWORDS.find((kw) => new RegExp(`\\b${kw}\\b`).test(upperTarget));
    if (matchedBrand) {
      for (const m of pcbu.rawModels) {
        if (new RegExp(`\\b${matchedBrand}\\b`).test(m.label.toUpperCase())) {
          matchedKeys.add(m.key);
        }
      }
    }
  }

  const itemCodes = new Set<string>();
  const generalServiceCodes = new Set<string>();
  const matchedModelLabels: string[] = [];

  for (const key of matchedKeys) {
    const label = pcbu.rawModels.find((m) => m.key === key)?.label;
    if (label) matchedModelLabels.push(label);

    const codes = pcbu.codesByModel.get(key);
    if (codes) {
      for (const c of codes) itemCodes.add(c);
    }
    const gCodes = pcbu.generalServiceCodesByModel.get(key);
    if (gCodes) {
      for (const c of gCodes) generalServiceCodes.add(c);
    }
  }

  return {
    tier,
    itemCodes: itemCodes.size > 0 ? itemCodes : null,
    generalServiceCodes: generalServiceCodes.size > 0 ? generalServiceCodes : null,
    matchedModelLabels,
    isPcbuVehicle: tier !== null || itemCodes.size > 0,
  };
}

const LABOUR_STOP_WORDS = new Set([
  'with',
  'from',
  'into',
  'for',
  'the',
  'and',
  'assy',
  'assembly',
  'tata',
  'type',
  'part',
  'item',
  'unit',
  'left',
  'right',
  'front',
  'rear',
  'upper',
  'lower',
  'genuine',
  'original',
  'change',
  'replace',
  'replacement',
  'replacment',
  'remove',
  'refit',
  'fitting',
  'check',
  'clean',
  'cleaning',
  'overhaul',
  'repair',
  'service',
  'labour',
  'charge',
  'complete',
  'both',
  'side',
  'each',
  'new',
  'old',
  'kit',
  'set',
  'nos',
]);

function normalizeLabourKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function tokenizeMeaningful(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !LABOUR_STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

interface LabourIntentRule {
  test: (
    descLower: string,
    codeUpper: string,
    isLubricant: boolean,
    itemGroupLower: string
  ) => boolean;
  score: (labDescLower: string, labGroupLower: string) => number;
}

const ITEM_GROUP_TO_PCBU_GROUPS: Record<string, string[]> = {
  'engine item': ['engine'],
  'clutch & gearbox item': ['clutch', 'gear', 'transmission', 'transaxle'],
  'control & accelerator system': ['control', 'accelerator', 'cable'],
  'suspension item': ['suspension', 'shock', 'strut'],
  'front & rear axle item': ['axle', 'wheel', 'hub', 'shaft', 'suspension', 'steering'],
  'propeller shaft item': ['propeller', 'prop', 'shaft', 'drive'],
  'brake system item': ['brake'],
  'steering item': ['steering'],
  'fuel system': ['fuel', 'injection', 'diesel', 'petrol'],
  'cooling system': ['cooling', 'radiator'],
  'electrical item': ['electrical', 'electric', 'wiring', 'light'],
  'body item': ['body', 'door', 'glass', 'trim', 'cabin'],
  'lub item': ['lub', 'oil', 'periodic', 'service', 'general', 'maintenance', 'pm'],
};

function groupMatchesItemGroup(labGroupLower: string, itemGroupLower: string): boolean {
  if (!labGroupLower || !itemGroupLower) return false;
  const keywords = ITEM_GROUP_TO_PCBU_GROUPS[itemGroupLower];
  if (!keywords) return false;
  return keywords.some((kw) => labGroupLower.includes(kw));
}

const LABOUR_INTENT_RULES: LabourIntentRule[] = [
  // Engine Oil & Oil Filter -> "ENGINE OIL & FILTER CHANGE"
  {
    test: (d, c, isLub, grp) =>
      ((isLub || grp === 'lub item' || /\boil\b/.test(d)) &&
        /\b(engine\s*oil|eng\.?\s*oil|lube\s*oil|15w\s*40|5w\s*30|0w\s*20|10w\s*40|20w\s*50|5w\s*40|tmgo)\b/.test(
          `${d} ${c.toLowerCase()}`
        )) ||
      /\boil[\s,./_-]*filter\b|\blube[\s,./_-]*filter\b|\bfilter[\s,./_-]*(?:element[\s,./_-]*)?oil\b|\belement[\s,./_-]*oil[\s,./_-]*filter\b/.test(
        d
      ),
    score: (ld) => {
      if (/\bengine\s*oil\b/.test(ld) && /\bfilter\b/.test(ld)) return 110;
      if (/\bengine\s*oil\b/.test(ld)) return 90;
      if (/\boil[\s,./_-]*filter\b/.test(ld)) return 85;
      return 0;
    },
  },
  // Fuel Filter -> "FUEL FILTER REPLACEMENT WITH AIR BLEEDING"
  {
    test: (d, _c, _isLub, grp) =>
      /\b(fuel[\s,./_-]*filter|diesel[\s,./_-]*filter|petrol[\s,./_-]*filter|filter[\s,./_-]*(?:element[\s,./_-]*)?(?:fuel|diesel|petrol)|water[\s,./_-]*separator|fuel[\s,./_-]*cartridge|primary[\s,./_-]*fuel|secondary[\s,./_-]*fuel)\b/.test(
        d
      ) ||
      (grp === 'fuel system' && /\b(filter|element|cartridge)\b/.test(d)),
    score: (ld) => {
      if (/\bfuel\s*filter\b/.test(ld) && /\bbleed/.test(ld)) return 110;
      if (/\bfuel\s*filter\b/.test(ld)) return 95;
      return 0;
    },
  },
  // Air Filter -> "AIR FILTER REPLACMENT" (catches Tata naming variants: FILTER,AIR / ELEMENT AIR / AIR CLEANER / etc.)
  {
    test: (d) =>
      !/\bcabin\b|\ba\/?c\b|\bpollen\b|\bdust\b|\bhvac\b|\bblower\b|\bair[\s,./_-]*con|\bair[\s,./_-]*bag|\bair[\s,./_-]*dryer|\bair[\s,./_-]*compressor/.test(
        d
      ) &&
      (/\bair[\s,./_-]*(?:filter|cleaner|element|cartridge)\b/.test(d) ||
        /\bfilter[\s,./_-]*(?:assy[\s,./_-]*|element[\s,./_-]*|cartridge[\s,./_-]*)?air\b/.test(d) ||
        /\belement[\s,./_-]*(?:assy[\s,./_-]*)?air\b/.test(d) ||
        /\bcleaner[\s,./_-]*element\b/.test(d) ||
        /\bprimary[\s,./_-]*air\b/.test(d) ||
        /\bsecondary[\s,./_-]*air\b/.test(d) ||
        /\ba\/f\s*element\b/.test(d)),
    score: (ld) => {
      if (/\bcabin\b|\ba\/?c\b|\bpollen\b/.test(ld)) return 0;
      if (/\bair[\s,./_-]*(filter|cleaner)\b/.test(ld) && /\breplac|change/.test(ld)) return 115;
      if (/\bfilter[\s,./_-]*air\b/.test(ld) && /\breplac|change/.test(ld)) return 110;
      if (/\bair[\s,./_-]*(filter|cleaner)\b/.test(ld)) return 95;
      return 0;
    },
  },
  // Cabin / AC / Pollen Filter
  {
    test: (d) =>
      /\b(cabin[\s,./_-]*filter|ac[\s,./_-]*filter|a\/c[\s,./_-]*filter|pollen[\s,./_-]*filter|dust[\s,./_-]*filter|hvac[\s,./_-]*filter)\b/.test(
        d
      ),
    score: (ld) => {
      if (/\b(cabin|pollen|a\/c|ac|dust)\s*filter\b/.test(ld)) return 105;
      return 0;
    },
  },
  // Coolant
  {
    test: (d, _c, isLub, grp) =>
      (isLub || grp === 'lub item' || grp === 'cooling system' || /\bcoolant|antifreeze\b/.test(d)) &&
      /\b(coolant|antifreeze|radiator\s*coolant)\b/.test(d) &&
      !/\btank|bottle|hose|pipe|cap\b/.test(d),
    score: (ld) => (/\bcoolant\b/.test(ld) ? 95 : 0),
  },
  // Gear / Transmission / Differential Oil
  {
    test: (d) =>
      /\b(gear\s*oil|transmission\s*oil|transaxle\s*oil|diff(?:erential)?\s*oil|80w\s*90|75w\s*90|85w\s*140|atf)\b/.test(
        d
      ),
    score: (ld) => {
      if (/\b(gear|transmission|transaxle|diff(?:erential)?)\s*oil\b/.test(ld)) return 95;
      return 0;
    },
  },
  // Brake Fluid / Oil
  {
    test: (d) => /\b(brake\s*fluid|brake\s*oil|dot\s*3|dot\s*4)\b/.test(d),
    score: (ld) => {
      if (/\bbrake\s*(fluid|oil)\b/.test(ld)) return 95;
      if (/\bbrake\s*bleed/.test(ld)) return 80;
      return 0;
    },
  },
  // Brake Pad / Disc Pad
  {
    test: (d, _c, _isLub, grp) =>
      /\b(brake\s*pad|disc\s*pad|pad\s*kit|pad\s*set)\b/.test(d) ||
      (grp === 'brake system item' && /\bpad\b/.test(d)),
    score: (ld) => {
      if (/\b(brake|disc)\s*pad\b/.test(ld)) return 95;
      if (/\bfront\s*brake\b/.test(ld)) return 75;
      return 0;
    },
  },
  // Brake Shoe / Lining
  {
    test: (d, _c, _isLub, grp) =>
      /\b(brake\s*shoe|shoe\s*kit|brake\s*lining)\b/.test(d) ||
      (grp === 'brake system item' && /\b(shoe|lining)\b/.test(d)),
    score: (ld) => {
      if (/\bbrake\s*(shoe|lining)\b/.test(ld)) return 95;
      if (/\brear\s*brake\b/.test(ld)) return 75;
      return 0;
    },
  },
  // Brake Disc / Rotor / Drum
  {
    test: (d, _c, _isLub, grp) =>
      /\b(brake\s*disc|brake\s*rotor|brake\s*drum)\b/.test(d) ||
      (grp === 'brake system item' && /\b(disc|rotor|drum)\b/.test(d)),
    score: (ld) => (/\b(brake\s*disc|rotor|brake\s*drum)\b/.test(ld) ? 95 : 0),
  },
  // Spark Plug
  {
    test: (d) => /\bspark\s*plug\b/.test(d),
    score: (ld) => (/\bspark\s*plug\b/.test(ld) ? 95 : 0),
  },
  // Clutch items -> strongly prefer "CLUTCH SYSTEM OVERHAULING"
  {
    test: (d, _c, _isLub, grp) =>
      !/\bcable|pedal|master\s*cyl|slave\s*cyl|fluid|oil|hose|pipe|switch|reservoir\b/.test(d) &&
      (/\b(clutch\s*plate|clutch\s*disc|pressure\s*plate|clutch\s*cover|clutch\s*kit|clutch\s*set|release\s*bearing|clutch\s*bearing|driven\s*plate|clutch\s*assy|clutch\s*assembly|throw\s*out\s*bearing)\b/.test(
        d
      ) ||
        (grp === 'clutch & gearbox item' && /\bclutch\b/.test(d))),
    score: (ld) => {
      if (/\bclutch\s*system\s*overhaul/.test(ld)) return 125;
      if (/\bclutch\b/.test(ld) && /\boverhaul/.test(ld)) return 115;
      if (/\bclutch\b/.test(ld) && /\b(replace|replac|assy|assembly|kit|plate|set|change)\b/.test(ld)) {
        return 95;
      }
      if (/\bclutch\b/.test(ld) && !/\bcable|pedal|master|slave|cylinder|fluid|oil|bleed\b/.test(ld)) {
        return 80;
      }
      return 0;
    },
  },
  // Timing Belt / Kit
  {
    test: (d) => /\b(timing\s*belt|timing\s*kit|cam\s*belt)\b/.test(d),
    score: (ld) => (/\btiming\s*(belt|kit)\b/.test(ld) ? 98 : 0),
  },
  // Fan / Drive / Serpentine / V-Belt / AC Belt
  {
    test: (d) =>
      /\b(fan\s*belt|drive\s*belt|serpentine\s*belt|v[\s-]*belt|poly\s*belt|ribbed\s*belt|alternator\s*belt|ac\s*belt|a\/c\s*belt|micro[\s-]*v\s*belt)\b/.test(
        d
      ),
    score: (ld) => {
      if (/\btiming\b/.test(ld)) return 0;
      if (/\b(fan|drive|serpentine|v[\s-]*belt|alternator|ac|a\/c)\s*belt\b/.test(ld)) return 95;
      if (/\bbelt\b/.test(ld)) return 80;
      return 0;
    },
  },
  // Wiper Blade
  {
    test: (d) => /\b(wiper\s*blade|wiper\s*kit|wiper\s*set)\b/.test(d),
    score: (ld) => (/\bwiper\b/.test(ld) ? 95 : 0),
  },
  // Battery
  {
    test: (d) => /\bbattery\b/.test(d) && !/\bclamp|terminal|tray|cable|bracket|cover|box\b/.test(d),
    score: (ld) => (/\bbattery\b/.test(ld) && !/\bcharge|charging|cable|terminal\b/.test(ld) ? 92 : 0),
  },
  // Water Pump
  {
    test: (d) => /\bwater\s*pump\b/.test(d) && !/\bgasket|seal|pulley|hose|pipe|belt\b/.test(d),
    score: (ld) => (/\bwater\s*pump\b/.test(ld) ? 95 : 0),
  },
  // Radiator
  {
    test: (d) => /\bradiator\b/.test(d) && !/\bcap|hose|pipe|fan|mount|shroud|tank|coolant|bracket\b/.test(d),
    score: (ld) => (/\bradiator\b/.test(ld) && !/\bcap|hose|fan|flush|clean\b/.test(ld) ? 92 : 0),
  },
  // Alternator
  {
    test: (d) => /\balternator\b/.test(d) && !/\bbelt|pulley|brush|regulator|bearing|bracket|wire|cable\b/.test(d),
    score: (ld) => (/\balternator\b/.test(ld) && !/\bbelt\b/.test(ld) ? 92 : 0),
  },
  // Starter Motor
  {
    test: (d) => /\b(starter\s*motor|self\s*starter|starter\s*assy)\b/.test(d),
    score: (ld) => (/\bstarter\b/.test(ld) ? 92 : 0),
  },
  // Shock Absorber / Strut
  {
    test: (d) => /\b(shock\s*absorber|strut|damper)\b/.test(d) && !/\bmount|bush|boot|pad|cap\b/.test(d),
    score: (ld) => (/\b(shock\s*absorber|strut)\b/.test(ld) ? 90 : 0),
  },
  // Ball Joint / Tie Rod / Stabilizer Link / Lower Arm
  {
    test: (d) => /\bball\s*joint\b/.test(d),
    score: (ld) => (/\bball\s*joint\b/.test(ld) ? 90 : 0),
  },
  {
    test: (d) => /\btie\s*rod\b/.test(d),
    score: (ld) => (/\btie\s*rod\b/.test(ld) ? 90 : 0),
  },
  {
    test: (d) => /\b(stabilizer\s*link|link\s*rod|sway\s*bar\s*link)\b/.test(d),
    score: (ld) => (/\b(stabilizer|link\s*rod)\b/.test(ld) ? 90 : 0),
  },
  {
    test: (d) => /\b(lower\s*arm|control\s*arm|wishbone)\b/.test(d) && !/\bbush\b/.test(d),
    score: (ld) => (/\b(lower\s*arm|control\s*arm|wishbone)\b/.test(ld) ? 90 : 0),
  },
  // Wheel Bearing / Hub Bearing
  {
    test: (d) => /\b(wheel\s*bearing|hub\s*bearing)\b/.test(d),
    score: (ld) => (/\b(wheel|hub)\s*bearing\b/.test(ld) ? 90 : 0),
  },
];

/**
 * Finds the best matching PCBU labour row for a newly added spare part.
 * Uses Item Code group (cross-matched against PCBU Col I group) + Description intent rules.
 * Returns null if no confident match exists OR if that labour is already added.
 */
export function matchPcbuLabourForPart(
  part: { itemCode: string; description: string; isLubricant: boolean; itemGroup?: string },
  pcbu: ParsedPcbuData | null,
  tier: PcbuTier | null,
  existingLabourDescriptions: Set<string>
): { entry: PcbuLabourEntry; rate: number } | null {
  if (!pcbu || !tier || pcbu.labourEntries.length === 0) return null;

  const descLower = part.description.toLowerCase();
  const codeUpper = part.itemCode.toUpperCase();
  const itemGroupLower = (part.itemGroup ?? '').trim().toLowerCase();
  const isFront = /\b(front|frt|fr)\b/.test(descLower);
  const isRear = /\b(rear|rr)\b/.test(descLower);

  const pickBestForRule = (
    scorer: (labDescLower: string, labGroupLower: string) => number
  ): { entry: PcbuLabourEntry; rate: number; score: number } | null => {
    let best: { entry: PcbuLabourEntry; rate: number; score: number } | null = null;
    for (const entry of pcbu.labourEntries) {
      const rate = getPcbuRateForTier(entry, tier);
      if (rate <= 0) continue;
      const ld = entry.description.toLowerCase();
      const lg = entry.group.toLowerCase();
      let s = scorer(ld, lg);
      if (s <= 0) continue;
      // Strong bonus when PCBU Col I labour group matches Item Code group
      if (groupMatchesItemGroup(lg, itemGroupLower)) s += 25;
      // Front/rear alignment bonus when part specifies position
      if (isFront && /\bfront|frt\b/.test(ld)) s += 5;
      if (isRear && /\brear|rr\b/.test(ld)) s += 5;
      if (isFront && /\brear|rr\b/.test(ld) && !/\bfront|frt\b/.test(ld)) s -= 10;
      if (isRear && /\bfront|frt\b/.test(ld) && !/\brear|rr\b/.test(ld)) s -= 10;
      if (!best || s > best.score) {
        best = { entry, rate, score: s };
      }
    }
    return best;
  };

  // 1. Check high-precision intent rules
  for (const rule of LABOUR_INTENT_RULES) {
    if (!rule.test(descLower, codeUpper, part.isLubricant, itemGroupLower)) continue;
    const hit = pickBestForRule(rule.score);
    if (hit) {
      const normKey = normalizeLabourKey(hit.entry.description);
      if (existingLabourDescriptions.has(normKey)) return null;
      return { entry: hit.entry, rate: hit.rate };
    }
  }

  // 2. Smart group-aligned token overlap fallback
  const partTokens = tokenizeMeaningful(part.description);
  if (partTokens.length >= 1) {
    let best: { entry: PcbuLabourEntry; rate: number; score: number } | null = null;
    for (const entry of pcbu.labourEntries) {
      const rate = getPcbuRateForTier(entry, tier);
      if (rate <= 0) continue;
      const lg = entry.group.toLowerCase();
      const sameGroup = groupMatchesItemGroup(lg, itemGroupLower);
      const labTokens = new Set(tokenizeMeaningful(entry.description));
      let overlap = 0;
      for (const tok of partTokens) {
        if (labTokens.has(tok)) overlap += 1;
      }
      // Require >= 2 matching tokens globally, or >= 1 strong token (>= 5 chars) when Col I group matches
      const strongGroupMatch =
        sameGroup && overlap === 1 && partTokens.some((t) => t.length >= 5 && labTokens.has(t));
      if (overlap >= 2 || strongGroupMatch) {
        const score = overlap * 10 + (sameGroup ? 15 : 0);
        if (!best || score > best.score) {
          best = { entry, rate, score };
        }
      }
    }
    if (best) {
      const normKey = normalizeLabourKey(best.entry.description);
      if (existingLabourDescriptions.has(normKey)) return null;
      return { entry: best.entry, rate: best.rate };
    }
  }

  return null;
}

export { normalizeLabourKey };
