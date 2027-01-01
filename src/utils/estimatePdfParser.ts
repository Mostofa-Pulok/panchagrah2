import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { normalizeCode } from './reportEngine';
import {
  ESTIMATE_ITEM_GROUPS,
  classifyEstimateItemGroup,
  detectIsLubricant,
  type AlternativeCodeEntry,
  type EstimateBranchInfo,
  type EstimateDraftState,
  type EstimateItemGroup,
  type EstimateLabourLine,
  type EstimatePartLine,
  type EstimateSignatory,
  type EstimateUnitType,
  type EstimateVehicleInfo,
} from './estimateEngine';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfToken {
  text: string;
  x: number;
  y: number; // global descending-friendly coordinate (page offset applied)
  page: number;
  width: number;
  height: number;
}

interface PdfLine {
  y: number;
  page: number;
  tokens: PdfToken[];
  text: string;
}

export interface ParsedEstimatePdfResult {
  draft: Partial<EstimateDraftState> & {
    vehicle: EstimateVehicleInfo;
    parts: EstimatePartLine[];
    labour: EstimateLabourLine[];
    remarks: string;
    signatory: EstimateSignatory;
    branch: EstimateBranchInfo;
    serviceMode?: 'paid' | 'in_house';
  };
  partsCount: number;
  labourCount: number;
  warnings: string[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function parseCleanNumber(raw: string): number {
  const cleaned = raw.replace(/[,৳\s]+/g, '').trim();
  if (!cleaned) return Number.NaN;
  return Number.parseFloat(cleaned);
}

function isNumericToken(raw: string): boolean {
  const cleaned = raw.replace(/[,৳\s]+/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(cleaned);
}

function matchKnownGroupName(lineText: string): EstimateItemGroup | null {
  const norm = lineText.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) return null;
  for (const g of ESTIMATE_ITEM_GROUPS) {
    if (norm === g.toLowerCase()) return g;
  }
  // Fuzzy fallback for slightly spaced PDF text
  for (const g of ESTIMATE_ITEM_GROUPS) {
    if (g !== 'Other' && norm.startsWith(g.toLowerCase())) return g;
  }
  return null;
}

function normalizeUnitType(raw: string): EstimateUnitType | null {
  const u = raw.trim().toUpperCase();
  if (u === 'NOS' || u === 'NO' || u === 'PCS') return 'NOS';
  if (u === 'LTR' || u === 'LITER' || u === 'LITRE' || u === 'L') return 'Ltr';
  if (u === 'SET' || u === 'SETS') return 'SET';
  return null;
}

function extractLinesFromPdfTokens(tokens: PdfToken[]): PdfLine[] {
  // Group by page then Y coordinate within 3.2pt
  const byPage = new Map<number, PdfToken[]>();
  for (const t of tokens) {
    if (!byPage.has(t.page)) byPage.set(t.page, []);
    byPage.get(t.page)!.push(t);
  }

  const allLines: PdfLine[] = [];
  const pages = Array.from(byPage.keys()).sort((a, b) => a - b);

  for (const page of pages) {
    const pageTokens = byPage.get(page)!;
    // Sort top-to-bottom (higher Y first in PDF user space)
    pageTokens.sort((a, b) => b.y - a.y || a.x - b.x);

    const rows: { y: number; tokens: PdfToken[] }[] = [];
    for (const tok of pageTokens) {
      let target = rows.find((r) => Math.abs(r.y - tok.y) <= Math.max(2.8, tok.height * 0.48));
      if (!target) {
        target = { y: tok.y, tokens: [] };
        rows.push(target);
      }
      target.tokens.push(tok);
    }

    rows.sort((a, b) => b.y - a.y);
    for (const row of rows) {
      row.tokens.sort((a, b) => a.x - b.x);
      // Merge adjacent tokens on the exact same line with tiny gap for cleaner text
      const mergedText = row.tokens
        .map((t) => t.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!mergedText) continue;
      allLines.push({
        y: row.y,
        page,
        tokens: row.tokens,
        text: mergedText,
      });
    }
  }

  return allLines;
}

interface ColBounds {
  slMaxX: number;
  partNoMaxX: number;
  descMaxX: number;
  unitMaxX: number;
  offerMaxX: number;
  qtyMaxX: number;
  perUnitMaxX: number;
  totalWoVatMaxX: number;
  disPctMaxX: number;
  disAmtMaxX: number;
  afterDisMaxX: number;
  vatMaxX: number;
}

function detectPartsColumns(headerLines: PdfLine[], pageWidth: number): ColBounds {
  // Default proportional boundaries matching A4 EstimatePrintSheet (percentage of page width)
  const margin = pageWidth * 0.03;
  const usable = pageWidth - margin * 2;
  const fallback: ColBounds = {
    slMaxX: margin + usable * 0.035,
    partNoMaxX: margin + usable * 0.148,
    descMaxX: margin + usable * 0.365,
    unitMaxX: margin + usable * 0.412,
    offerMaxX: margin + usable * 0.476,
    qtyMaxX: margin + usable * 0.515,
    perUnitMaxX: margin + usable * 0.585,
    totalWoVatMaxX: margin + usable * 0.66,
    disPctMaxX: margin + usable * 0.706,
    disAmtMaxX: margin + usable * 0.77,
    afterDisMaxX: margin + usable * 0.846,
    vatMaxX: margin + usable * 0.91,
  };

  // Try refining boundaries directly from detected header tokens
  const flatTokens = headerLines.flatMap((l) => l.tokens);
  const findX = (pattern: RegExp): number | null => {
    const match = flatTokens.find((t) => pattern.test(t.text.trim()));
    return match ? match.x + match.width / 2 : null;
  };

  const slX = findX(/^SL$/i);
  const partX = findX(/^Part$/i) ?? findX(/Part\s*No/i);
  const descX = findX(/^Description$/i);
  const unitX = findX(/^Unit$/i);
  const offerX = findX(/^Offer$/i);
  const qtyX = findX(/^Qty$/i);

  if (slX !== null && partX !== null && descX !== null && unitX !== null && offerX !== null && qtyX !== null) {
    return {
      ...fallback,
      slMaxX: (slX + partX) / 2,
      partNoMaxX: (partX + descX) / 2,
      descMaxX: (descX + unitX) / 2,
      unitMaxX: (unitX + offerX) / 2,
      offerMaxX: (offerX + qtyX) / 2,
      qtyMaxX: qtyX + (qtyX - offerX) * 0.45,
    };
  }

  return fallback;
}

function isPartHeaderRow(text: string): boolean {
  const l = text.toLowerCase();
  return (
    (l.includes('part no') && l.includes('description')) ||
    (l.includes('sl') && l.includes('unit') && l.includes('offer')) ||
    (l.includes('per unit price') && l.includes('dis(%)')) ||
    (l.includes('w/o vat') && l.includes('total vat') && l.includes('amount')) ||
    /^type\s+status\s+w\/o/i.test(l) ||
    /^vat\)\s*$/i.test(l) ||
    /^dis\.\s+vat\s+vat\)$/i.test(l)
  );
}

/**
 * Parses a part row line into structured numeric & text columns.
 * Works reliably using unit/offer status tokens ("NOS|Ltr|SET" + "Offer|No Offer") as clean pivots!
 */
function parsePartAnchorLine(
  line: PdfLine,
  cols: ColBounds
): {
  sl: number;
  partNo: string;
  description: string;
  unitType: EstimateUnitType | null;
  offerStatus: 'Offer' | 'No Offer' | null;
  qty: number;
  unitPriceWoVat: number;
  totalPriceWoVat: number;
  discountPct: number;
  totalDisAmt: number;
  totalPriceAfterDis: number;
  totalVat: number;
  amountInclVat: number;
} | null {
  const firstTok = line.tokens[0];
  if (!firstTok || !/^\d{1,3}$/.test(firstTok.text.trim())) return null;
  // Ensure SL is near the left edge of the table
  if (firstTok.x > cols.slMaxX + 25) return null;

  const sl = Number.parseInt(firstTok.text.trim(), 10);
  const fullText = line.text;

  // Pivot regex matches: <unit> <Offer|No Offer> <qty> <perUnit> <totalWoVat> <dis%> <disAmt> <afterDis> <vat> <amount>
  const pivotMatch = fullText.match(
    /^\d{1,3}\s+(.*?)\s+(NOS|Ltr|LTR|SET|Set|PCS)\s+(No\s+Offer|Offer)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s*$/i
  );

  if (pivotMatch) {
    const mid = pivotMatch[1].trim();
    const spaceIdx = mid.indexOf(' ');
    const partNo = spaceIdx !== -1 ? mid.slice(0, spaceIdx).trim() : mid;
    const description = spaceIdx !== -1 ? mid.slice(spaceIdx + 1).trim() : '';

    return {
      sl,
      partNo,
      description,
      unitType: normalizeUnitType(pivotMatch[2]),
      offerStatus: /no\s+offer/i.test(pivotMatch[3]) ? 'No Offer' : 'Offer',
      qty: parseCleanNumber(pivotMatch[4]),
      unitPriceWoVat: parseCleanNumber(pivotMatch[5]),
      totalPriceWoVat: parseCleanNumber(pivotMatch[6]),
      discountPct: parseCleanNumber(pivotMatch[7]),
      totalDisAmt: parseCleanNumber(pivotMatch[8]),
      totalPriceAfterDis: parseCleanNumber(pivotMatch[9]),
      totalVat: parseCleanNumber(pivotMatch[10]),
      amountInclVat: parseCleanNumber(pivotMatch[11]),
    };
  }

  // Fallback: column-based split (handles when wrapped description left only numbers on SL row)
  const rightNums: number[] = [];
  for (let i = line.tokens.length - 1; i >= 1; i--) {
    const txt = line.tokens[i].text.trim();
    if (isNumericToken(txt)) {
      rightNums.unshift(parseCleanNumber(txt));
      if (rightNums.length === 8) break;
    } else if (rightNums.length >= 6) {
      break;
    }
  }
  if (rightNums.length < 8) return null;

  const partToks = line.tokens.filter(
    (t, idx) => idx > 0 && t.x < cols.partNoMaxX && !isNumericToken(t.text)
  );
  const descToks = line.tokens.filter(
    (t, idx) => idx > 0 && t.x >= cols.partNoMaxX && t.x < cols.descMaxX
  );
  const unitTok = line.tokens.find((t) => normalizeUnitType(t.text) !== null);
  const rowLower = line.text.toLowerCase();
  const offerStatus: 'Offer' | 'No Offer' | null = rowLower.includes('no offer')
    ? 'No Offer'
    : /\boffer\b/.test(rowLower)
      ? 'Offer'
      : null;

  return {
    sl,
    partNo: partToks.map((t) => t.text).join('').trim() || (line.tokens[1]?.text.trim() ?? ''),
    description: descToks.map((t) => t.text).join(' ').trim(),
    unitType: unitTok ? normalizeUnitType(unitTok.text) : null,
    offerStatus,
    qty: rightNums[0],
    unitPriceWoVat: rightNums[1],
    totalPriceWoVat: rightNums[2],
    discountPct: rightNums[3],
    totalDisAmt: rightNums[4],
    totalPriceAfterDis: rightNums[5],
    totalVat: rightNums[6],
    amountInclVat: rightNums[7],
  };
}

export async function parseEstimatePdfFile(
  file: File,
  catalogByCode: Map<string, AlternativeCodeEntry>,
  fallbackBranch: EstimateBranchInfo
): Promise<ParsedEstimatePdfResult> {
  const warnings: string[] = [];
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  const allTokens: PdfToken[] = [];
  let firstPageWidth = 595; // A4 pt default

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    if (p === 1) firstPageWidth = viewport.width;

    const textContent = await page.getTextContent();
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str || !str.trim()) continue;
      const tx = item.transform;
      allTokens.push({
        text: str.trim(),
        x: tx[4],
        y: tx[5],
        page: p,
        width: item.width || 0,
        height: item.height || Math.abs(tx[3]) || 8,
      });
    }
  }

  const lines = extractLinesFromPdfTokens(allTokens);

  const isInHousePdf = lines.some(
    (l) =>
      /estimate\s+of\s+spare\s+parts/i.test(l.text) ||
      /estimate\s+of\s+labou?r\s+charge/i.test(l.text) ||
      /sub\s*total\s*\(\s*spare\s*\)/i.test(l.text) ||
      /total\s+estimated\s+spare/i.test(l.text)
  );

  if (isInHousePdf) {
    return parseInHouseEstimatePdf(lines, catalogByCode, fallbackBranch);
  }

  const branch: EstimateBranchInfo = { ...fallbackBranch };
  const vehicle: EstimateVehicleInfo = {
    vehRegNo: '',
    customerName: '',
    address: '',
    chassisNo: '',
    runningKm: '',
    model: '',
    subject: '',
    refNo: '',
    printDate: '',
  };
  const signatory: EstimateSignatory = { name: '', id: '', desig: '' };
  let remarks = '';

  type Section = 'header' | 'meta' | 'parts' | 'labour' | 'summary' | 'terms' | 'signatory';
  let section: Section = 'header';

  const partsLines: PdfLine[] = [];
  const partsHeaderLines: PdfLine[] = [];
  const labourLines: PdfLine[] = [];
  let seenBranchLine = false;
  let seenMobileLine = false;
  const extractedAddressParts: string[] = [];

  for (const line of lines) {
    const txt = line.text;
    const lower = txt.toLowerCase();

    if (/^ref\s*:/i.test(txt)) {
      section = 'meta';
    } else if (/a\.\s*spare\s*parts\s*details/i.test(txt)) {
      section = 'parts';
      continue;
    } else if (/b\.\s*labour\s*charge\s*details/i.test(txt)) {
      section = 'labour';
      continue;
    } else if (/^in-?\s*word\s*:/i.test(txt)) {
      section = 'summary';
      continue;
    } else if (/terms\s*&\s*condit/i.test(txt)) {
      section = 'terms';
      continue;
    } else if (/^best\s*regards/i.test(txt)) {
      section = 'signatory';
      continue;
    }

    if (section === 'header') {
      const stripped = txt
        .replace(/TATA\s*MOTORS/gi, '')
        .replace(/Connecting\s*Aspirations/gi, '')
        .replace(/NITO[L]?-?NILOY/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!stripped) continue;

      if (/nitol\s*motors\s*limited/i.test(stripped)) {
        branch.companyTitle = stripped;
      } else if (/branc[eh]\s*name\s*:/i.test(stripped)) {
        const m = stripped.match(/branc[eh]\s*name\s*:\s*(.*)$/i);
        const val = (m?.[1] ?? '').trim();
        branch.branchLine = val ? `Brance Name: ${val}` : stripped;
        seenBranchLine = true;
      } else if (/mobile\s*:/i.test(stripped)) {
        const m = stripped.match(/mobile\s*:\s*(.*)$/i);
        const val = (m?.[1] ?? '').trim();
        branch.mobileLine = val ? `MOBILE: ${val}` : stripped;
        seenMobileLine = true;
      } else if (seenBranchLine && !seenMobileLine) {
        extractedAddressParts.push(stripped);
        branch.addressLine = extractedAddressParts.join(', ');
      }
      continue;
    }

    if (section === 'meta') {
      if (/^ref\s*:/i.test(txt)) {
        const refMatch = txt.match(/ref\s*:\s*(.*?)(?:\s+print\s*date\s*:\s*(.*))?$/i);
        if (refMatch) {
          vehicle.refNo = (refMatch[1] ?? '').trim();
          if (refMatch[2]) vehicle.printDate = refMatch[2].trim();
        }
      } else if (/print\s*date\s*:/i.test(txt)) {
        const m = txt.match(/print\s*date\s*:\s*(.*)$/i);
        if (m) vehicle.printDate = m[1].trim();
      } else if (/^customer\s*:/i.test(txt)) {
        vehicle.customerName = txt.replace(/^customer\s*:\s*/i, '').trim();
      } else if (/^add?ress?\s*:/i.test(txt)) {
        vehicle.address = txt.replace(/^add?ress?\s*:\s*/i, '').trim();
      } else if (/^subject\s*:/i.test(txt)) {
        const subj = txt.replace(/^subject\s*:\s*/i, '').trim();
        const reg = subj.replace(/^estimated\s*cost\s*of\s*vehicle\s*repair\s*works\s*/i, '').trim();
        vehicle.vehRegNo = reg;
      } else if (/^chassis\s*no\s*:/i.test(txt)) {
        vehicle.chassisNo = txt.replace(/^chassis\s*no\s*:\s*/i, '').trim();
      } else if (/^model\s*:/i.test(txt)) {
        vehicle.model = txt.replace(/^model\s*:\s*/i, '').trim();
      }
      continue;
    }

    if (section === 'parts') {
      if (isPartHeaderRow(txt)) {
        partsHeaderLines.push(line);
      }
      partsLines.push(line);
      continue;
    }

    if (section === 'labour') {
      labourLines.push(line);
      continue;
    }

    if (section === 'summary') {
      if (/^remarks\s*:/i.test(txt)) {
        remarks = txt.replace(/^remarks\s*:\s*/i, '').trim();
      } else if (
        remarks &&
        !/total\s*quotation|total\s*discount|parts\s*vat|labour\s*vat|final\s*quotation/i.test(lower)
      ) {
        remarks = `${remarks} ${txt}`.trim();
      }
      continue;
    }

    if (section === 'signatory') {
      if (/^name\s*:/i.test(txt)) {
        signatory.name = txt.replace(/^name\s*:\s*/i, '').trim();
      } else if (/^id\s*:/i.test(txt)) {
        signatory.id = txt.replace(/^id\s*:\s*/i, '').trim();
      } else if (/^desig\s*:/i.test(txt)) {
        signatory.desig = txt.replace(/^desig\s*:\s*/i, '').trim();
      }
    }
  }

  // Parse Parts with vertical-midpoint wrapped-description merging
  const cols = detectPartsColumns(partsHeaderLines, firstPageWidth);
  const parsedParts: EstimatePartLine[] = [];

  type PartsItemKind = 'group' | 'anchor' | 'boundary' | 'wrap';
  interface TaggedPartLine {
    kind: PartsItemKind;
    line: PdfLine;
    group?: EstimateItemGroup;
    anchor?: NonNullable<ReturnType<typeof parsePartAnchorLine>>;
  }

  const tagged: TaggedPartLine[] = [];
  for (const line of partsLines) {
    const txt = line.text;
    const lower = txt.toLowerCase();

    if (isPartHeaderRow(txt)) {
      tagged.push({ kind: 'boundary', line });
      continue;
    }
    if (/^sub\s*total\s*\(/i.test(txt) || /^total\s+[\d,]+/i.test(txt) || lower === 'total') {
      tagged.push({ kind: 'boundary', line });
      continue;
    }

    const groupMatch = matchKnownGroupName(txt);
    if (groupMatch && line.tokens.every((t) => !isNumericToken(t.text))) {
      tagged.push({ kind: 'group', line, group: groupMatch });
      continue;
    }

    const anchor = parsePartAnchorLine(line, cols);
    if (anchor) {
      tagged.push({ kind: 'anchor', line, anchor });
      continue;
    }

    // Filter out pure header fragments like "Type Status W/O Vat"
    if (/^(unit|offer|per\s*unit|w\/o\s*vat|total\s*dis|amt|dis\.|vat\)|including)/i.test(txt)) {
      tagged.push({ kind: 'boundary', line });
      continue;
    }

    tagged.push({ kind: 'wrap', line });
  }

  // Assign each 'wrap' line to the nearest 'anchor' on the SAME page inside the same group/boundary span
  let currentGroup: EstimateItemGroup = 'Other';
  const anchorMeta: {
    idx: number;
    group: EstimateItemGroup;
    line: PdfLine;
    anchor: NonNullable<ReturnType<typeof parsePartAnchorLine>>;
    extraDescAbove: string[];
    extraDescBelow: string[];
    extraPartNo: string[];
  }[] = [];

  for (let i = 0; i < tagged.length; i++) {
    const item = tagged[i];
    if (item.kind === 'group' && item.group) {
      currentGroup = item.group;
    } else if (item.kind === 'anchor' && item.anchor) {
      anchorMeta.push({
        idx: i,
        group: currentGroup,
        line: item.line,
        anchor: item.anchor,
        extraDescAbove: [],
        extraDescBelow: [],
        extraPartNo: [],
      });
    }
  }

  for (let i = 0; i < tagged.length; i++) {
    const item = tagged[i];
    if (item.kind !== 'wrap') continue;

    // Look for nearest anchor on same page without crossing a boundary/group
    let prevAnchor: (typeof anchorMeta)[number] | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (tagged[j].kind === 'boundary' || tagged[j].kind === 'group') break;
      if (tagged[j].kind === 'anchor') {
        const found = anchorMeta.find((a) => a.idx === j);
        if (found && found.line.page === item.line.page) prevAnchor = found;
        break;
      }
    }

    let nextAnchor: (typeof anchorMeta)[number] | null = null;
    for (let j = i + 1; j < tagged.length; j++) {
      if (tagged[j].kind === 'boundary' || tagged[j].kind === 'group') break;
      if (tagged[j].kind === 'anchor') {
        const found = anchorMeta.find((a) => a.idx === j);
        if (found && found.line.page === item.line.page) nextAnchor = found;
        break;
      }
    }

    let target: (typeof anchorMeta)[number] | null = null;
    let isAbove = false;
    if (prevAnchor && !nextAnchor) {
      target = prevAnchor;
      isAbove = false;
    } else if (!prevAnchor && nextAnchor) {
      target = nextAnchor;
      isAbove = true;
    } else if (prevAnchor && nextAnchor) {
      const distPrev = Math.abs(prevAnchor.line.y - item.line.y);
      const distNext = Math.abs(item.line.y - nextAnchor.line.y);
      if (distNext < distPrev) {
        target = nextAnchor;
        isAbove = true;
      } else {
        target = prevAnchor;
        isAbove = false;
      }
    }

    if (!target) continue;

    // Split wrap line tokens between Part No col and Description col
    const pToks = item.line.tokens.filter((t) => t.x < cols.partNoMaxX && t.x >= cols.slMaxX - 10);
    const dToks = item.line.tokens.filter((t) => t.x >= cols.partNoMaxX - 4 && t.x < cols.unitMaxX + 5);
    if (pToks.length > 0 && pToks.every((t) => /^[A-Z0-9-]+$/i.test(t.text))) {
      target.extraPartNo.push(pToks.map((t) => t.text).join(''));
    }
    const dText = (dToks.length > 0 ? dToks : item.line.tokens.filter((t) => t.x >= cols.partNoMaxX - 4))
      .map((t) => t.text)
      .join(' ')
      .trim();
    if (dText) {
      if (isAbove) {
        target.extraDescAbove.push(dText);
      } else {
        target.extraDescBelow.push(dText);
      }
    }
  }

  for (const am of anchorMeta) {
    const a = am.anchor;
    const partNo = [a.partNo, ...am.extraPartNo].join('').trim();
    const description = [...am.extraDescAbove, a.description, ...am.extraDescBelow]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');

    const qty = Number.isFinite(a.qty) && a.qty > 0 ? a.qty : 1;
    const afterDis = Number.isFinite(a.totalPriceAfterDis) ? a.totalPriceAfterDis : 0;
    const totalVat = Number.isFinite(a.totalVat) ? a.totalVat : 0;
    const amountIncl = Number.isFinite(a.amountInclVat) ? a.amountInclVat : 0;
    const disPct = Number.isFinite(a.discountPct) && a.discountPct > 0 ? a.discountPct : 0;

    // Back-calculate exact VAT rate from PDF row (7.5% vs 15%)
    const catalogMatch = catalogByCode.get(normalizeCode(partNo));
    let vatRate = 0.15;
    if (afterDis > 0 && totalVat > 0) {
      const ratio = totalVat / afterDis;
      vatRate = ratio < 0.1125 ? 0.075 : 0.15;
    } else if (catalogMatch) {
      vatRate = catalogMatch.vatRate;
    }

    // Reconstruct exact VAT-included unit price so our engine reproduces the PDF amounts cleanly
    let priceInclVat = 0;
    if (amountIncl > 0 && qty > 0) {
      if (disPct > 0 && disPct < 100) {
        priceInclVat = Math.round(((amountIncl / (1 - disPct / 100)) / qty) * 100) / 100;
      } else {
        priceInclVat = Math.round((amountIncl / qty) * 100) / 100;
      }
    } else if (a.unitPriceWoVat > 0) {
      priceInclVat = Math.round(a.unitPriceWoVat * (1 + vatRate) * 100) / 100;
    } else if (catalogMatch) {
      priceInclVat = catalogMatch.activePriceInclVat;
    }

    // Snap to exact sheet price when within rounding tolerance (±1.5 Tk) to keep decimals clean
    if (catalogMatch && catalogMatch.activePriceInclVat > 0 && Math.abs(catalogMatch.activePriceInclVat - priceInclVat) <= 1.5) {
      priceInclVat = catalogMatch.activePriceInclVat;
    }

    const isLub = catalogMatch?.isLubricant ?? detectIsLubricant(partNo, '', description);
    const unitType: EstimateUnitType = a.unitType ?? catalogMatch?.unitType ?? (isLub ? 'Ltr' : 'NOS');
    const offerStatus: 'Offer' | 'No Offer' = a.offerStatus ?? catalogMatch?.offerStatus ?? 'No Offer';
    const groupName: EstimateItemGroup =
      am.group || catalogMatch?.itemGroup || classifyEstimateItemGroup(partNo, isLub);

    parsedParts.push({
      id: makeId('part'),
      partNo,
      description: description || catalogMatch?.description || partNo,
      groupName,
      unitType,
      offerStatus,
      qty,
      priceInclVat,
      ptsPriceInclVat: catalogMatch?.ptsPrice || priceInclVat,
      offerPriceInclVat: catalogMatch?.offerPrice || (offerStatus === 'Offer' ? priceInclVat : 0),
      vatRate,
      discountPct: disPct,
      priceSource: catalogMatch?.source ?? 'manual',
      isLubricant: isLub,
      rawType: catalogMatch?.type || catalogMatch?.fastLocal || '',
    });
  }

  // Parse Labour Charge rows
  const parsedLabour: EstimateLabourLine[] = [];
  interface LabourAnchor {
    idx: number;
    line: PdfLine;
    desc: string;
    price: number;
    extraAbove: string[];
    extraBelow: string[];
  }
  const labAnchors: LabourAnchor[] = [];
  const labWraps: { idx: number; line: PdfLine }[] = [];

  for (let i = 0; i < labourLines.length; i++) {
    const line = labourLines[i];
    const txt = line.text;
    const lower = txt.toLowerCase();

    if (
      (lower.includes('job description') && lower.includes('price')) ||
      /^total\s+[\d,]/i.test(txt) ||
      /^labour\s*vat/i.test(txt) ||
      /^grand\s*total/i.test(txt)
    ) {
      if (/^total\s+[\d,]/i.test(txt) || /^labour\s*vat/i.test(txt) || /^grand\s*total/i.test(txt)) {
        break;
      }
      continue;
    }

    const match = txt.match(/^(\d{1,2})\s+(.*?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s*$/);
    if (match) {
      const price = parseCleanNumber(match[3]);
      if (Number.isFinite(price)) {
        labAnchors.push({
          idx: i,
          line,
          desc: match[2].trim(),
          price,
          extraAbove: [],
          extraBelow: [],
        });
        continue;
      }
    }

    // Empty placeholder labour row ("1 0 0") -> skip
    if (/^\d{1,2}\s+0\s+0$/.test(txt)) continue;

    labWraps.push({ idx: i, line });
  }

  for (const w of labWraps) {
    let best: LabourAnchor | null = null;
    let bestDist = Infinity;
    let isAbove = false;
    for (const a of labAnchors) {
      if (a.line.page !== w.line.page) continue;
      const dist = Math.abs(a.line.y - w.line.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = a;
        isAbove = w.line.y > a.line.y;
      }
    }
    if (best) {
      if (isAbove) best.extraAbove.push(w.line.text);
      else best.extraBelow.push(w.line.text);
    }
  }

  for (const a of labAnchors) {
    const desc = [...a.extraAbove, a.desc, ...a.extraBelow]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
    if (desc || a.price > 0) {
      parsedLabour.push({
        id: makeId('lab'),
        description: desc || 'Labour Charge',
        price: a.price > 0 ? a.price : 0,
      });
    }
  }

  if (!vehicle.refNo && parsedParts.length === 0 && parsedLabour.length === 0) {
    warnings.push(
      'No estimate items were detected in this PDF. Make sure it is a text-based PDF saved from Print → Save as PDF (not a scanned photo).'
    );
  } else if (parsedParts.length === 0 && parsedLabour.length === 0) {
    warnings.push('Header details loaded, but no spare parts or labour rows were found in the PDF.');
  }

  return {
    draft: {
      branch,
      vehicle,
      parts: parsedParts,
      labour: parsedLabour,
      remarks,
      signatory,
      serviceMode: 'paid',
    },
    partsCount: parsedParts.length,
    labourCount: parsedLabour.length,
    warnings,
  };
}

function isLooksLikePartCode(token: string): boolean {
  const t = token.trim();
  if (!t || t.length < 4 || t.length > 22) return false;
  if (!/^[A-Z0-9][A-Z0-9._-]*$/i.test(t)) return false;
  // Real Tata/local part codes contain at least 3 digits (e.g. 279009130131, G279009130131, TMGO1234)
  const digitCount = (t.match(/\d/g) ?? []).length;
  return digitCount >= 3;
}

function parseInHouseEstimatePdf(
  lines: PdfLine[],
  catalogByCode: Map<string, AlternativeCodeEntry>,
  fallbackBranch: EstimateBranchInfo
): ParsedEstimatePdfResult {
  const warnings: string[] = [];
  const branch: EstimateBranchInfo = { ...fallbackBranch };
  const vehicle: EstimateVehicleInfo = {
    vehRegNo: '',
    customerName: '',
    address: '',
    chassisNo: '',
    runningKm: '',
    model: '',
    subject: '',
    refNo: '',
    printDate: '',
  };
  const signatory: EstimateSignatory = { name: '', id: '', desig: '' };

  type Section = 'header' | 'to' | 'meta' | 'parts' | 'labour' | 'terms' | 'signatory';
  let section: Section = 'header';

  const toLines: string[] = [];
  const partsLines: PdfLine[] = [];
  const labourLines: PdfLine[] = [];
  let partsHeaderLine: PdfLine | null = null;
  let detectedLabDisPct = 0;

  for (const line of lines) {
    const txt = line.text.trim();
    if (!txt) continue;

    if (/^date\s*:/i.test(txt) && (section === 'header' || section === 'to')) {
      vehicle.printDate = txt.replace(/^date\s*:\s*/i, '').trim();
      continue;
    }
    if (/^to\s*,?$/i.test(txt) && section === 'header') {
      section = 'to';
      continue;
    }
    if (/^subject\s*:/i.test(txt)) {
      vehicle.subject = txt.replace(/^subject\s*:\s*/i, '').trim();
      section = 'meta';
      continue;
    }
    if (/estimate\s+of\s+spare\s+parts/i.test(txt)) {
      section = 'parts';
      continue;
    }
    if (/estimate\s+of\s+labou?r\s+charge/i.test(txt)) {
      section = 'labour';
      continue;
    }
    if (/total\s+estimated\s+spare/i.test(txt)) {
      section = 'terms';
      continue;
    }
    if (/terms\s*&\s*condit/i.test(txt)) {
      section = 'terms';
      continue;
    }
    if (/^best\s*regards/i.test(txt)) {
      section = 'signatory';
      continue;
    }

    if (section === 'header') {
      const cleaned = txt
        .replace(/TATA\s*MOTORS/gi, '')
        .replace(/Connecting\s*Aspirations/gi, '')
        .replace(/NITOL-?NILOY/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) continue;
      if (/nitol\s*motors/i.test(cleaned)) {
        branch.companyTitle = cleaned;
      } else if (!/date\s*:/i.test(cleaned)) {
        branch.addressLine = cleaned;
      }
      continue;
    }

    if (section === 'to') {
      if (/^(veh\.?\s*reg|model\s*:|running\s*km|dear\s*sir)/i.test(txt)) {
        section = 'meta';
      } else {
        toLines.push(txt);
        continue;
      }
    }

    if (section === 'meta') {
      if (/veh\.?\s*reg\s*no\s*:/i.test(txt)) {
        const regMatch = txt.match(/veh\.?\s*reg\s*no\s*:\s*(.*?)(?:\s+model\s*:\s*(.*))?$/i);
        if (regMatch) {
          vehicle.vehRegNo = (regMatch[1] ?? '').trim();
          if (regMatch[2]) vehicle.model = regMatch[2].trim();
        }
      } else if (/model\s*:/i.test(txt) && !/veh\.?\s*reg/i.test(txt)) {
        const m = txt.match(/model\s*:\s*(.*)$/i);
        if (m) vehicle.model = m[1].trim();
      }
      if (/running\s*km\s*:/i.test(txt)) {
        const kmMatch = txt.match(
          /running\s*km\s*:\s*(.*?)(?:\s+(?:chassis\s*no|delivery\s*date)\s*:.*)?$/i
        );
        if (kmMatch) vehicle.runningKm = (kmMatch[1] ?? '').trim();
      }
      if (/chassis\s*no\s*:/i.test(txt)) {
        const chMatch = txt.match(/chassis\s*no\s*:\s*(.*)$/i);
        if (chMatch) vehicle.chassisNo = (chMatch[1] ?? '').trim();
      }
      continue;
    }

    if (section === 'parts') {
      if (/sl\.?\s*no/i.test(txt) && (/parts?\s*description/i.test(txt) || /unit\s*price/i.test(txt))) {
        partsHeaderLine = line;
        continue;
      }
      if (/^sub\s*total\s*\(\s*spare\s*\)/i.test(txt)) continue;
      if (/no\s+spare\s+parts\s+added/i.test(txt)) continue;
      partsLines.push(line);
      continue;
    }

    if (section === 'labour') {
      const disMatch = txt.match(/sub\s*total\s*\(\s*labou?r\s*\)\s*[-–]\s*([\d.]+)\s*%\s*discount/i);
      if (disMatch) {
        const pct = parseCleanNumber(disMatch[1]);
        if (Number.isFinite(pct) && pct > 0) detectedLabDisPct = pct;
        continue;
      }
      if (/^sub\s*total\s*\(\s*labou?r\s*\)/i.test(txt)) continue;
      if (/sl\.?\s*no/i.test(txt) && /unit\s*price/i.test(txt)) continue;
      labourLines.push(line);
      continue;
    }

    if (section === 'signatory') {
      if (/^name\s*:/i.test(txt)) signatory.name = txt.replace(/^name\s*:\s*/i, '').trim();
      else if (/^id\s*:/i.test(txt)) signatory.id = txt.replace(/^id\s*:\s*/i, '').trim();
      else if (/^desig\s*:/i.test(txt)) signatory.desig = txt.replace(/^desig\s*:\s*/i, '').trim();
    }
  }

  if (toLines.length > 0) {
    vehicle.customerName = toLines[0].trim();
    if (toLines.length > 1) {
      vehicle.address = toLines.slice(1).join(', ').trim();
    }
  }

  // Detect whether parts header contains ITEM CODE column and compute X bounds
  const hasItemCodeCol = Boolean(partsHeaderLine && /item\s*code/i.test(partsHeaderLine.text));
  let itemCodeMaxX = 0;
  let slMaxX = 65;
  if (partsHeaderLine) {
    const toks = partsHeaderLine.tokens;
    const findMid = (re: RegExp): number | null => {
      const t = toks.find((tk) => re.test(tk.text));
      return t ? t.x + t.width / 2 : null;
    };
    const slTok = toks.find((tk) => /^sl/i.test(tk.text));
    const itemTok = toks.find((tk) => /^item$/i.test(tk.text) || /item\s*code/i.test(tk.text));
    const descTok = toks.find((tk) => /^parts?$/i.test(tk.text) || /description/i.test(tk.text));
    if (slTok && itemTok) {
      slMaxX = (slTok.x + slTok.width + itemTok.x) / 2;
    } else if (slTok) {
      slMaxX = slTok.x + slTok.width + 8;
    }
    const codeEndX = findMid(/^code$/i) ?? (itemTok ? itemTok.x + itemTok.width : null);
    if (hasItemCodeCol && codeEndX !== null && descTok) {
      itemCodeMaxX = (codeEndX + descTok.x) / 2 + 12;
    }
  }

  // Parse In-house Spare Parts rows (handles both with and without ITEM CODE, plus wrapped descriptions)
  interface InHouseAnchor {
    line: PdfLine;
    partNo: string;
    desc: string;
    unitPrice: number;
    qty: number;
    mrpPrice: number;
    extraAbove: string[];
    extraBelow: string[];
  }
  const partAnchors: InHouseAnchor[] = [];
  const partWraps: PdfLine[] = [];

  for (const line of partsLines) {
    const txt = line.text;
    const m = txt.match(
      /^(\d{1,3})\s+(.*?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)(?:\s+.*)?$/
    );
    if (m) {
      const middle = m[2].trim();
      const unitPrice = parseCleanNumber(m[3]);
      const qty = parseCleanNumber(m[4]);
      const mrpPrice = parseCleanNumber(m[5]);

      if (Number.isFinite(unitPrice) && Number.isFinite(qty) && Number.isFinite(mrpPrice)) {
        let partNo = '';
        let desc = middle;

        if (hasItemCodeCol) {
          // Prefer column boundary if available, otherwise split first code-like token
          const firstSpace = middle.indexOf(' ');
          const firstToken = firstSpace !== -1 ? middle.slice(0, firstSpace).trim() : middle;
          const restText = firstSpace !== -1 ? middle.slice(firstSpace + 1).trim() : '';

          if (itemCodeMaxX > 0) {
            const codeToks = line.tokens.filter(
              (t, idx) => idx > 0 && t.x >= slMaxX - 6 && t.x < itemCodeMaxX
            );
            const candidateCode = codeToks.map((t) => t.text).join('').trim();
            if (candidateCode && isLooksLikePartCode(candidateCode)) {
              partNo = candidateCode;
              const descToks = line.tokens.filter((t) => {
                if (t.x < itemCodeMaxX) return false;
                if (isNumericToken(t.text)) return false;
                return true;
              });
              // Better: strip candidateCode from the front of middle
              const idxInMid = middle.indexOf(codeToks[0].text);
              if (idxInMid !== -1) {
                const afterCode = middle
                  .slice(idxInMid + codeToks[codeToks.length - 1].text.length)
                  .trim();
                desc = afterCode || descToks.map((t) => t.text).join(' ').trim();
              } else {
                desc = restText || middle;
              }
            } else if (isLooksLikePartCode(firstToken)) {
              partNo = firstToken;
              desc = restText;
            }
          } else if (isLooksLikePartCode(firstToken)) {
            partNo = firstToken;
            desc = restText;
          }
        } else {
          // Even without ITEM CODE header, safely split if first token is unmistakably a part code
          const firstSpace = middle.indexOf(' ');
          if (firstSpace !== -1) {
            const firstToken = middle.slice(0, firstSpace).trim();
            if (isLooksLikePartCode(firstToken) && catalogByCode.has(normalizeCode(firstToken))) {
              partNo = firstToken;
              desc = middle.slice(firstSpace + 1).trim();
            }
          }
        }

        partAnchors.push({
          line,
          partNo,
          desc,
          unitPrice,
          qty: qty > 0 ? qty : 1,
          mrpPrice,
          extraAbove: [],
          extraBelow: [],
        });
        continue;
      }
    }
    partWraps.push(line);
  }

  for (const w of partWraps) {
    let best: InHouseAnchor | null = null;
    let bestDist = Infinity;
    let isAbove = false;
    for (const a of partAnchors) {
      if (a.line.page !== w.page) continue;
      const d = Math.abs(a.line.y - w.y);
      if (d < bestDist) {
        bestDist = d;
        best = a;
        isAbove = w.y > a.line.y;
      }
    }
    if (best && bestDist < 28) {
      if (isAbove) best.extraAbove.push(w.text);
      else best.extraBelow.push(w.text);
    }
  }

  const parsedParts: EstimatePartLine[] = partAnchors.map((a) => {
    const fullDesc = [...a.extraAbove, a.desc, ...a.extraBelow]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
    const catalogMatch = a.partNo ? catalogByCode.get(normalizeCode(a.partNo)) : undefined;
    const priceInclVat =
      a.unitPrice > 0 ? a.unitPrice : a.qty > 0 && a.mrpPrice > 0 ? a.mrpPrice / a.qty : 0;
    const isLub = catalogMatch?.isLubricant ?? detectIsLubricant(a.partNo, '', fullDesc);
    const groupName =
      catalogMatch?.itemGroup ?? classifyEstimateItemGroup(a.partNo || fullDesc, isLub);
    const unitType: EstimateUnitType = catalogMatch?.unitType ?? (isLub ? 'Ltr' : 'NOS');
    return {
      id: makeId('part'),
      partNo: a.partNo || '—',
      description: fullDesc || catalogMatch?.description || a.partNo || 'Spare Part',
      groupName,
      unitType,
      offerStatus: 'No Offer',
      qty: a.qty,
      priceInclVat: Math.round(priceInclVat * 100) / 100,
      ptsPriceInclVat: catalogMatch?.ptsPrice || Math.round(priceInclVat * 100) / 100,
      offerPriceInclVat: catalogMatch?.offerPrice || 0,
      vatRate: catalogMatch?.vatRate ?? 0.15,
      discountPct: 0,
      priceSource: catalogMatch?.source ?? 'manual',
      isLubricant: isLub,
      rawType: catalogMatch?.type || catalogMatch?.fastLocal || '',
    };
  });

  // Parse In-house Labor Charge rows (supports wrapped descriptions like "RUBBER HANGER REPLACE ... / REPAIR")
  interface InHouseLabAnchor {
    line: PdfLine;
    desc: string;
    price: number;
    extraAbove: string[];
    extraBelow: string[];
  }
  const labAnchors: InHouseLabAnchor[] = [];
  const labWraps: PdfLine[] = [];

  for (const line of labourLines) {
    const txt = line.text;
    // Matches: SL <desc> <unitPrice> <qty> <mrpPrice>
    const m3 = txt.match(
      /^(\d{1,3})\s+(.*?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)(?:\s+.*)?$/
    );
    if (m3) {
      const unitP = parseCleanNumber(m3[3]);
      const mrpP = parseCleanNumber(m3[5]);
      const price = Number.isFinite(unitP) && unitP > 0 ? unitP : Number.isFinite(mrpP) ? mrpP : 0;
      labAnchors.push({
        line,
        desc: m3[2].trim(),
        price,
        extraAbove: [],
        extraBelow: [],
      });
      continue;
    }
    // Fallback: SL <desc> <price>
    const m1 = txt.match(/^(\d{1,3})\s+(.*?)\s+(-?[\d,]+(?:\.\d+)?)\s*$/);
    if (m1) {
      const price = parseCleanNumber(m1[3]);
      if (Number.isFinite(price)) {
        labAnchors.push({
          line,
          desc: m1[2].trim(),
          price,
          extraAbove: [],
          extraBelow: [],
        });
        continue;
      }
    }
    if (/^\d{1,3}\s+0\s+1\s+0$/.test(txt)) continue;
    labWraps.push(line);
  }

  for (const w of labWraps) {
    let best: InHouseLabAnchor | null = null;
    let bestDist = Infinity;
    let isAbove = false;
    for (const a of labAnchors) {
      if (a.line.page !== w.page) continue;
      const d = Math.abs(a.line.y - w.y);
      if (d < bestDist) {
        bestDist = d;
        best = a;
        isAbove = w.y > a.line.y;
      }
    }
    if (best && bestDist < 28) {
      if (isAbove) best.extraAbove.push(w.text);
      else best.extraBelow.push(w.text);
    }
  }

  const parsedLabour: EstimateLabourLine[] = labAnchors
    .map((a) => ({
      id: makeId('lab'),
      description:
        [...a.extraAbove, a.desc, ...a.extraBelow]
          .map((s) => s.trim())
          .filter(Boolean)
          .join(' ') || 'Labour Charge',
      price: a.price > 0 ? a.price : 0,
      discountPct: detectedLabDisPct > 0 ? detectedLabDisPct : 0,
    }))
    .filter((l) => l.description || l.price > 0);

  if (parsedParts.length === 0 && parsedLabour.length === 0) {
    warnings.push(
      'No spare parts or labor rows were detected in this In-house PDF. Make sure it is a text-based PDF saved from Print → Save as PDF.'
    );
  }

  return {
    draft: {
      branch,
      vehicle,
      parts: parsedParts,
      labour: parsedLabour,
      remarks: '',
      signatory,
      serviceMode: 'in_house',
    },
    partsCount: parsedParts.length,
    labourCount: parsedLabour.length,
    warnings,
  };
}
