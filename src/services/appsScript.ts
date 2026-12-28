import type { SheetMetadata } from '../types';

export interface AppsScriptResponse {
  ok?: boolean;
  error?: string;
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
 * Read-Only Google Apps Script Web App API
 *
 * Deploy Instructions:
 * 1. Open your Google Sheet → Extensions → Apps Script
 * 2. Delete existing code and paste this entire script
 * 3. Click Deploy → New deployment → Type: Web app
 * 4. Execute as: Me
 * 5. Who has access: Anyone
 * 6. Click Deploy, authorize access, and copy the Web App URL (.../exec)
 */

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = ss.getSheets();
    var sheetNames = sheets.map(function (s) {
      return s.getName();
    });

    var params = (e && e.parameter) ? e.parameter : {};
    var action = (params.action || 'all').toLowerCase();

    if (action === 'meta') {
      return jsonOutput({
        ok: true,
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
  if (options?.tabs && options.tabs.length > 0) {
    requestUrl.searchParams.set('tabs', options.tabs.join(','));
  }

  let res: Response;
  try {
    res = await fetch(requestUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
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
  };

  return payload;
}

export function detectDefaultTabs(sheetNames: string[]): {
  issueReportTab: string;
  itemListTab: string;
  openJobCardTab: string;
  aceMappingTab: string;
  currentStockTab: string;
  fleetCustomerTab: string;
  revenueReportTab: string;
} {
  const findBest = (patterns: RegExp[]): string => {
    for (const pattern of patterns) {
      const match = sheetNames.find((name) => pattern.test(name.trim()));
      if (match) return match;
    }
    return '';
  };

  const issueReportTab =
    findBest([/^issue\s*report$/i, /issue\s*report/i, /\bissue\b/i, /\breport\b/i]) ||
    sheetNames[0] ||
    '';

  const itemListTab =
    findBest([/^item\s*list$/i, /item\s*list/i, /\bitem\b/i, /catalog/i, /\blist\b/i]) ||
    sheetNames.find((n) => n !== issueReportTab) ||
    sheetNames[0] ||
    '';

  const openJobCardTab = findBest([
    /^all\s*open\s*job\s*card$/i,
    /all\s*open\s*job/i,
    /open\s*job\s*card/i,
    /job\s*card/i,
  ]);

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

  return {
    issueReportTab,
    itemListTab,
    openJobCardTab: resolvedOpenJc,
    aceMappingTab: resolvedAce,
    currentStockTab: resolvedCurrentStock,
    fleetCustomerTab: fleetCustomerMatch ?? '',
    revenueReportTab: revenueReportMatch ?? '',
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
