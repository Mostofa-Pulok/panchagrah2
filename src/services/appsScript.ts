import type { SheetMetadata } from '../types';

export interface AppsScriptResponse {
  ok?: boolean;
  error?: string;
  version?: string;
  spreadsheetId?: string;
  title?: string;
  sheetNames?: string[];
  tabs?: Record<string, unknown[][]>;
  tabName?: string;
  values?: unknown[][];
}

export interface DirectSheetPayload {
  metadata: SheetMetadata;
  tabs: Record<string, string[][]>;
  fetchedAt: string; // ISO string
  apiUrl: string;
  version?: string;
}

export class AppsScriptError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AppsScriptError';
    this.status = status;
  }
}

export const APPS_SCRIPT_CODE_TEMPLATE = `/**
 * Nitol Motors Scrap Disposal & Workshop Dashboard
 * Read-Only Google Apps Script Web App API (with Live Version Check)
 *
 * Deploy Instructions:
 * 1. Open your Google Sheet → Extensions → Apps Script
 * 2. Delete existing code and paste this entire script
 * 3. Click Deploy → New deployment → Type: Web app
 * 4. Execute as: Me
 * 5. Who has access: Anyone
 * 6. Click Deploy, authorize access, and copy the Web App URL (.../exec)
 * 7. (Recommended for Vercel) Add VITE_APPS_SCRIPT_URL = <your .../exec URL> in
 *    Vercel Project Settings → Environment Variables, then Redeploy.
 * 8. (Optional for fastest change detection) In Apps Script → Triggers, add:
 *    - Function: markSheetUpdated, Event source: From spreadsheet, Type: On change
 */

function getSheetVersion() {
  var props = PropertiesService.getScriptProperties();
  var ver = props.getProperty('sheet_version');
  if (!ver) {
    ver = String(new Date().getTime());
    props.setProperty('sheet_version', ver);
  }
  return ver;
}

function markSheetUpdated() {
  PropertiesService.getScriptProperties().setProperty(
    'sheet_version',
    String(new Date().getTime())
  );
}

function onEdit(e) {
  markSheetUpdated();
}

function onChange(e) {
  markSheetUpdated();
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = (params.action || 'all').toLowerCase();

    if (action === 'version') {
      return jsonOutput({
        ok: true,
        version: getSheetVersion(),
      });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = ss.getSheets();
    var sheetNames = sheets.map(function (s) {
      return s.getName();
    });

    if (action === 'meta') {
      return jsonOutput({
        ok: true,
        version: getSheetVersion(),
        spreadsheetId: ss.getId(),
        title: ss.getName(),
        sheetNames: sheetNames,
      });
    }

    if (action === 'tab' && params.name) {
      var targetSheet = ss.getSheetByName(params.name);
      if (!targetSheet) {
        return jsonOutput({
          ok: false,
          error: 'Tab not found: ' + params.name,
          sheetNames: sheetNames,
        });
      }
      var tabValues = targetSheet.getDataRange().getDisplayValues();
      return jsonOutput({
        ok: true,
        version: getSheetVersion(),
        spreadsheetId: ss.getId(),
        title: ss.getName(),
        sheetNames: sheetNames,
        tabName: params.name,
        values: tabValues,
      });
    }

    // Default: return requested tabs (or all tabs if ?tabs= not specified)
    var requestedList = [];
    if (params.tabs) {
      requestedList = params.tabs
        .split(',')
        .map(function (t) { return t.trim(); })
        .filter(function (t) { return t.length > 0; });
    }

    var tabsData = {};
    sheets.forEach(function (sheet) {
      var name = sheet.getName();
      if (requestedList.length > 0 && requestedList.indexOf(name) === -1) {
        return;
      }
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow === 0 || lastCol === 0) {
        tabsData[name] = [];
        return;
      }
      tabsData[name] = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    });

    return jsonOutput({
      ok: true,
      version: getSheetVersion(),
      spreadsheetId: ss.getId(),
      title: ss.getName(),
      sheetNames: sheetNames,
      tabs: tabsData,
    });
  } catch (err) {
    return jsonOutput({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function jsonOutput(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
`;

export function validateAppsScriptUrl(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogleAppsScript =
    (host === 'script.google.com' && parsed.pathname.includes('/macros/s/')) ||
    host === 'script.googleusercontent.com';

  if (!isGoogleAppsScript) {
    return null;
  }

  return parsed.toString();
}

export function getEnvAppsScriptUrl(): string {
  const raw = (import.meta.env.VITE_APPS_SCRIPT_URL as string | undefined) ?? '';
  return validateAppsScriptUrl(raw) ?? '';
}

export function getQueryAppsScriptUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('api') ?? '';
    return validateAppsScriptUrl(raw) ?? '';
  } catch {
    return '';
  }
}

export function buildShareableAppUrl(appsScriptUrl: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const valid = validateAppsScriptUrl(appsScriptUrl);
  if (!valid) return base;
  return `${base}?api=${encodeURIComponent(valid)}`;
}

function normalizeRows(rows: unknown): string[][] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell))) : []
  );
}

export async function fetchAllFromAppsScript(
  rawUrl: string,
  options?: { tabs?: string[] }
): Promise<DirectSheetPayload> {
  const validUrl = validateAppsScriptUrl(rawUrl);
  if (!validUrl) {
    throw new AppsScriptError(
      'Please enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).'
    );
  }

  const requestUrl = new URL(validUrl);
  requestUrl.searchParams.set('action', 'all');
  requestUrl.searchParams.set('_t', String(Date.now()));
  if (options?.tabs && options.tabs.length > 0) {
    requestUrl.searchParams.set('tabs', options.tabs.join(','));
  }

  let res: Response;
  try {
    res = await fetch(requestUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
    });
  } catch {
    throw new AppsScriptError(
      'Could not reach the Google Apps Script Web App URL. Make sure it is deployed with "Who has access: Anyone" and check your internet connection.'
    );
  }

  if (!res.ok) {
    throw new AppsScriptError(
      `Apps Script request failed (HTTP ${res.status}). Confirm the Web App URL ends with /exec and allows public read access.`,
      res.status
    );
  }

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
    throw new AppsScriptError(
      'Google returned a sign-in/HTML page instead of JSON. Redeploy your Apps Script Web App with "Execute as: Me" and "Who has access: Anyone".'
    );
  }

  let json: AppsScriptResponse;
  try {
    json = JSON.parse(text) as AppsScriptResponse;
  } catch {
    throw new AppsScriptError(
      'Invalid JSON received from Apps Script. Make sure you pasted the complete Code.gs script and created a new deployment.'
    );
  }

  if (json.ok === false || json.error) {
    throw new AppsScriptError(json.error || 'Apps Script returned an error.');
  }

  const sheetNames = Array.isArray(json.sheetNames)
    ? json.sheetNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    : Object.keys(json.tabs ?? {});

  const normalizedTabs: Record<string, string[][]> = {};
  if (json.tabs && typeof json.tabs === 'object') {
    for (const [name, rows] of Object.entries(json.tabs)) {
      normalizedTabs[name] = normalizeRows(rows);
    }
  } else if (json.tabName && Array.isArray(json.values)) {
    normalizedTabs[json.tabName] = normalizeRows(json.values);
  }

  const payload: DirectSheetPayload = {
    metadata: {
      spreadsheetId: json.spreadsheetId || 'apps-script',
      title: json.title || 'Google Sheet (Direct)',
      sheetNames,
    },
    tabs: normalizedTabs,
    fetchedAt: new Date().toISOString(),
    apiUrl: validUrl,
    version: typeof json.version === 'string' && json.version.trim() ? json.version.trim() : undefined,
  };

  return payload;
}

export async function fetchSheetVersion(
  rawUrl: string
): Promise<{ supported: boolean; version: string | null }> {
  const validUrl = validateAppsScriptUrl(rawUrl);
  if (!validUrl) return { supported: false, version: null };

  const requestUrl = new URL(validUrl);
  requestUrl.searchParams.set('action', 'version');
  requestUrl.searchParams.set('_t', String(Date.now()));

  const res = await fetch(requestUrl.toString(), {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    throw new AppsScriptError(`Version check failed (HTTP ${res.status}).`, res.status);
  }

  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    return { supported: false, version: null };
  }

  const json = JSON.parse(text) as AppsScriptResponse;
  if (typeof json.version === 'string' && json.version.trim() && !json.tabs) {
    return { supported: true, version: json.version.trim() };
  }

  // Older Code.gs deployment ignores ?action=version and returns full tabs
  return { supported: false, version: null };
}

export function computeTabSignature(rows: string[][]): string {
  let h = 0x811c9dc5;
  h ^= rows.length;
  h = Math.imul(h, 0x01000193);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    h ^= row.length;
    h = Math.imul(h, 0x01000193);
    for (let c = 0; c < row.length; c++) {
      const cell = row[c] ?? '';
      for (let k = 0; k < cell.length; k++) {
        h ^= cell.charCodeAt(k);
        h = Math.imul(h, 0x01000193);
      }
      h ^= 124; // '|'
      h = Math.imul(h, 0x01000193);
    }
    h ^= 10; // '\n'
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

export function computeTabSignaturesMap(tabs: Record<string, string[][]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, rows] of Object.entries(tabs)) {
    out[name] = computeTabSignature(rows ?? []);
  }
  return out;
}

export function mergeChangedTabs(
  prevTabs: Record<string, string[][]> | null,
  prevSignatures: Record<string, string> | null,
  incomingTabs: Record<string, string[][]>
): {
  mergedTabs: Record<string, string[][]>;
  nextSignatures: Record<string, string>;
  changedTabNames: Set<string>;
} {
  const mergedTabs: Record<string, string[][]> = prevTabs ? { ...prevTabs } : {};
  const nextSignatures: Record<string, string> = prevSignatures ? { ...prevSignatures } : {};
  const changedTabNames = new Set<string>();

  for (const [name, rows] of Object.entries(incomingTabs)) {
    const nextSig = computeTabSignature(rows ?? []);
    if (prevTabs && prevSignatures && prevTabs[name] && prevSignatures[name] === nextSig) {
      // Unchanged tab: keep cached reference as-is
      continue;
    }
    mergedTabs[name] = rows;
    nextSignatures[name] = nextSig;
    changedTabNames.add(name);
  }

  return { mergedTabs, nextSignatures, changedTabNames };
}

export function computePayloadSignature(tabs: Record<string, string[][]>): string {
  // Fast FNV-1a 32-bit hash over tab names and all cell values so unchanged polls skip re-renders
  let h = 0x811c9dc5;
  const tabNames = Object.keys(tabs).sort();
  for (let t = 0; t < tabNames.length; t++) {
    const name = tabNames[t];
    for (let i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    const tabSig = computeTabSignature(tabs[name] ?? []);
    for (let k = 0; k < tabSig.length; k++) {
      h ^= tabSig.charCodeAt(k);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 10;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

export function detectDefaultTabs(sheetNames: string[]): {
  issueReportTab: string;
  itemListTab: string;
  openJobCardTab: string;
  aceMappingTab: string;
  currentStockTab: string;
  fleetCustomerTab: string;
  revenueReportTab: string;
  grvReceiptTab: string;
  alternativeCodeTab: string;
  modelPartsTab: string;
  pcbuTab: string;
  tongiStockTab: string;
  tongiOpenJobCardTab: string;
  tongiIssueReportTab: string;
} {
  const findBest = (patterns: RegExp[], exclude?: (name: string) => boolean): string => {
    for (const pattern of patterns) {
      const match = sheetNames.find((name) => {
        if (exclude?.(name)) return false;
        return pattern.test(name.trim());
      });
      if (match) return match;
    }
    return '';
  };

  const issueReportTab =
    findBest(
      [/^issue\s*report$/i, /issue\s*report/i, /\bissue\b/i, /\breport\b/i],
      (name) => /tongi/i.test(name)
    ) ||
    sheetNames.find((n) => !/tongi/i.test(n)) ||
    sheetNames[0] ||
    '';

  const itemListTab =
    findBest([/^item\s*list$/i, /item\s*list/i, /\bitem\b/i, /catalog/i, /\blist\b/i]) ||
    sheetNames.find((n) => n !== issueReportTab) ||
    sheetNames[0] ||
    '';

  const openJobCardTab = findBest(
    [
      /^all\s*open\s*job\s*card$/i,
      /all\s*open\s*job/i,
      /open\s*job\s*card/i,
      /job\s*card/i,
    ],
    (name) => /tongi/i.test(name)
  );

  const aceMappingTab = findBest([
    /^ace\s*or\s*non\s*ace$/i,
    /ace\s*or\s*non/i,
    /non\s*ace/i,
    /\bace\b/i,
  ]);

  const resolvedOpenJc =
    openJobCardTab === issueReportTab || openJobCardTab === itemListTab ? '' : openJobCardTab;
  const resolvedAce =
    aceMappingTab === issueReportTab ||
    aceMappingTab === itemListTab ||
    aceMappingTab === resolvedOpenJc
      ? ''
      : aceMappingTab;

  const currentStockMatch = sheetNames.find((name) => {
    if (
      name === issueReportTab ||
      name === itemListTab ||
      name === resolvedOpenJc ||
      name === resolvedAce
    ) {
      return false;
    }
    const trimmed = name.trim();
    if (/tongi/i.test(trimmed)) return false;
    return (
      /^current\s*stock$/i.test(trimmed) ||
      /current\s*stock/i.test(trimmed) ||
      /\bstock\b/i.test(trimmed)
    );
  });

  const resolvedCurrentStock = currentStockMatch ?? '';

  const usedTabs = new Set([
    issueReportTab,
    itemListTab,
    resolvedOpenJc,
    resolvedAce,
    resolvedCurrentStock,
  ]);

  const fleetCustomerMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^fleet\s*customers?$/i.test(trimmed) ||
      /fleet\s*customer/i.test(trimmed) ||
      /\bfleet\b/i.test(trimmed)
    );
  });

  if (fleetCustomerMatch) {
    usedTabs.add(fleetCustomerMatch);
  }

  const revenueReportMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^revenue\s*report$/i.test(trimmed) ||
      /revenue\s*report/i.test(trimmed) ||
      /\brevenue\b/i.test(trimmed)
    );
  });

  if (revenueReportMatch) {
    usedTabs.add(revenueReportMatch);
  }

  const grvReceiptMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^grv[_\s-]*receipt[_\s-]*data$/i.test(trimmed) ||
      /grv.*receipt/i.test(trimmed) ||
      /\bgrv\b/i.test(trimmed)
    );
  });

  if (grvReceiptMatch) {
    usedTabs.add(grvReceiptMatch);
  }

  const alternativeCodeMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^alternative\s*codes?$/i.test(trimmed) ||
      /alternative\s*code/i.test(trimmed) ||
      /^alternate\s*codes?$/i.test(trimmed) ||
      /alt(?:ernat(?:ive|e))?\s*code/i.test(trimmed)
    );
  });

  if (alternativeCodeMatch) {
    usedTabs.add(alternativeCodeMatch);
  }

  const modelPartsMatch =
    findBest(
      [
        /^all\s*\(\s*model\s*(?:&|and)\s*parts?\s*\)$/i,
        /all\s*\(?\s*model\s*(?:&|and)\s*parts?/i,
        /model\s*(?:&|and)\s*parts?/i,
      ],
      (name) => usedTabs.has(name)
    ) || '';

  if (modelPartsMatch) {
    usedTabs.add(modelPartsMatch);
  }

  const pcbuMatch =
    findBest(
      [
        /^p\s*c\s*b\s*u$/i,
        /^p\s*c\s*u\s*b$/i,
        /\bpcbu\b/i,
        /\bpcub\b/i,
      ],
      (name) => usedTabs.has(name)
    ) || '';

  if (pcbuMatch) {
    usedTabs.add(pcbuMatch);
  }

  const tongiOpenJobCardMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^all\s*open\s*job\s*card\s*\(\s*tongi\s*\)$/i.test(trimmed) ||
      /all\s*open\s*job.*tongi/i.test(trimmed) ||
      /open\s*job.*tongi/i.test(trimmed) ||
      /job\s*card.*tongi/i.test(trimmed) ||
      /tongi.*job\s*card/i.test(trimmed)
    );
  });

  if (tongiOpenJobCardMatch) {
    usedTabs.add(tongiOpenJobCardMatch);
  }

  const tongiIssueReportMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    return (
      /^issue\s*report\s*\(\s*tongi\s*\)$/i.test(trimmed) ||
      /issue\s*report.*tongi/i.test(trimmed) ||
      /issue.*tongi/i.test(trimmed) ||
      /tongi.*issue/i.test(trimmed)
    );
  });

  if (tongiIssueReportMatch) {
    usedTabs.add(tongiIssueReportMatch);
  }

  const tongiStockMatch = sheetNames.find((name) => {
    if (usedTabs.has(name)) return false;
    const trimmed = name.trim();
    if (/job\s*card|issue/i.test(trimmed)) return false;
    return (
      /^tongi[_\s-]*stock$/i.test(trimmed) ||
      /tongi.*stock/i.test(trimmed) ||
      /\btongi\b/i.test(trimmed)
    );
  });

  return {
    issueReportTab,
    itemListTab,
    openJobCardTab: resolvedOpenJc,
    aceMappingTab: resolvedAce,
    currentStockTab: resolvedCurrentStock,
    fleetCustomerTab: fleetCustomerMatch ?? '',
    revenueReportTab: revenueReportMatch ?? '',
    grvReceiptTab: grvReceiptMatch ?? '',
    alternativeCodeTab: alternativeCodeMatch ?? '',
    modelPartsTab: modelPartsMatch,
    pcbuTab: pcbuMatch,
    tongiStockTab: tongiStockMatch ?? '',
    tongiOpenJobCardTab: tongiOpenJobCardMatch ?? '',
    tongiIssueReportTab: tongiIssueReportMatch ?? '',
  };
}

// Lightweight IndexedDB cache so large spreadsheets reload instantaneously offline / on refresh
const IDB_NAME = 'nitol_direct_sheet_cache_v1';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'latest';

function openCacheDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedSheetPayload(payload: DirectSheetPayload): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadCachedSheetPayload(): Promise<DirectSheetPayload | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result as DirectSheetPayload | undefined;
        if (!result || !result.metadata || !result.tabs) {
          resolve(null);
          return;
        }
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearCachedSheetPayload(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
