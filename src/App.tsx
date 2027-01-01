import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  RefreshCw,
} from 'lucide-react';
import {
  clearCachedSheetPayload,
  computePayloadSignature,
  computeTabSignaturesMap,
  detectDefaultTabs,
  fetchAllFromAppsScript,
  fetchSheetVersion,
  getEnvAppsScriptUrl,
  getQueryAppsScriptUrl,
  loadCachedSheetPayload,
  mergeChangedTabs,
  saveCachedSheetPayload,
  type DirectSheetPayload,
} from './services/appsScript';
import {
  deleteServicingModelKit,
  loadLocalServicingDrafts,
  loadSavedServicingKits,
  saveLocalServicingDrafts,
  saveServicingModelKit,
} from './services/servicingLocalStore';
import type {
  AceCategory,
  AppSettings,
  CanonicalItemName,
  DeclarationNotes,
  InventorySettings,
  ServiceBucket,
  SheetMetadata,
} from './types';
import {
  buildDeclarationCsv,
  computeReport,
  formatAmount,
  formatDisplayDate,
  formatQty,
  loadDeclarationNotes,
  loadSettings,
  parseAceMappingTab,
  parseIssueReportTab,
  parseItemListTab,
  parseOpenJobCardTab,
  saveDeclarationNotes,
  saveSettings,
  toIsoDate,
  triggerCsvDownload,
  type ParsedAceMapping,
  type ParsedIssueReport,
  type ParsedItemList,
  type ParsedOpenJobCards,
} from './utils/reportEngine';
import {
  computeInventoryReport,
  loadInventorySettings,
  parseCurrentStockTab,
  saveInventorySettings,
  type ParsedCurrentStock,
} from './utils/inventoryEngine';
import { computeVehicleReport } from './utils/vehicleEngine';
import { printWithFilename } from './utils/printHelper';
import {
  buildFleetReport,
  parseFleetCustomerTab,
  type ParsedFleetCustomers,
} from './utils/fleetEngine';
import {
  buildGoodwillReport,
  extractModelGroupMappings,
  formatGoodwillPeriodLabel,
  getMonthDateBounds,
  loadGoodwillAdjustments,
  parseRevenueReportTab,
  type GoodwillModelGroupEntry,
  type ParsedRevenueReport,
} from './utils/goodwillEngine';
import {
  buildServicingDataset,
  type ServicingModelKit,
} from './utils/servicingEngine';
import {
  parseGrvReceiptTab,
  type ParsedGrvReceipt,
} from './utils/grvEngine';
import {
  parseAlternativeCodeTab,
  parseBranchStockForEstimate,
  parseModelPartsTab,
  type ParsedAlternativeCode,
  type ParsedBranchEstimateStock,
  type ParsedModelPartsMap,
} from './utils/estimateEngine';
import { parsePcbuTab, type ParsedPcbuData } from './utils/pcbuEngine';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { SignedOutScreen } from './components/SignedOutScreen';
import {
  PasswordGateScreen,
  getMsUntilNextMidnight,
  isDailyAccessUnlocked,
} from './components/PasswordGateScreen';
import { DeclarationTable } from './components/DeclarationTable';
import { BreakdownCharts } from './components/BreakdownCharts';
import { IssueRecordsView } from './components/IssueRecordsView';
import { JobCardsView } from './components/JobCardsView';
import { ItemCatalogView } from './components/ItemCatalogView';
import { SheetSetupPanel } from './components/SheetSetupPanel';
import { InventoryDashboard } from './components/InventoryDashboard';
import { GrvDashboard, touchGrvSessionActivity } from './components/GrvDashboard';
import { EstimateDashboard } from './components/EstimateDashboard';
import { DailyDashboard } from './components/DailyDashboard';
import { VehicleInfoDashboard } from './components/VehicleInfoDashboard';
import { ServicingDashboard } from './components/ServicingDashboard';
import { SalesGoodwillView } from './components/SalesGoodwillView';
import { SpeedometerBootLoader } from './components/SpeedometerBootLoader';
import { HeaderExcavatorDiorama } from './components/HeaderExcavatorDiorama';
import { HomeDashboard, type HomeNavTarget } from './components/HomeDashboard';
import { ItemSearchDashboard } from './components/ItemSearchDashboard';
import { useHorizontalTabSwipe } from './hooks/useMobileGestures';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortMonth(yyyyMm: string): string {
  const m = yyyyMm.match(/^(\d{4})-(\d{2})$/);
  if (!m) return yyyyMm;
  const idx = Number.parseInt(m[2], 10) - 1;
  return `${SHORT_MONTHS[idx] ?? m[2]} ${m[1]}`;
}

type ActiveTab =
  | 'home'
  | 'itemsearch'
  | 'dashboard'
  | 'salesgoodwill'
  | 'inventory'
  | 'grv'
  | 'estimate'
  | 'daily'
  | 'vehicles'
  | 'servicing'
  | 'records'
  | 'jobcards'
  | 'catalog'
  | 'setup';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'itemsearch', label: 'Item Search' },
  { id: 'dashboard', label: 'Scrap Count' },
  { id: 'salesgoodwill', label: 'Sales GoodWill' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'grv', label: 'GRV' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'daily', label: 'Daily' },
  { id: 'vehicles', label: 'Vehicle Info' },
  { id: 'servicing', label: 'Servicing' },
];

const FOOTER_NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'records', label: 'Records' },
  { id: 'jobcards', label: 'Job Cards' },
  { id: 'catalog', label: 'Item Codes' },
  { id: 'setup', label: 'Sheet Setup' },
];

const TAB_TO_PATH: Record<ActiveTab, string> = {
  home: '/',
  itemsearch: '/ItemSearch',
  dashboard: '/ScrapCount',
  salesgoodwill: '/SalesGoodWill',
  inventory: '/Inventory',
  grv: '/GRV',
  estimate: '/Estimate',
  daily: '/Daily',
  vehicles: '/VehicleInfo',
  servicing: '/Servicing',
  records: '/Records',
  jobcards: '/JobCards',
  catalog: '/ItemCodes',
  setup: '/SheetSetup',
};

function resolveTabFromPath(pathname: string): ActiveTab {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const compact = clean.replace(/[^a-z0-9/]/g, '');
  switch (compact) {
    case '/':
    case '/home':
      return 'home';
    case '/itemsearch':
      return 'itemsearch';
    case '/scrapcount':
    case '/dashboard':
      return 'dashboard';
    case '/salesgoodwill':
      return 'salesgoodwill';
    case '/inventory':
      return 'inventory';
    case '/grv':
      return 'grv';
    case '/estimate':
      return 'estimate';
    case '/daily':
      return 'daily';
    case '/vehicleinfo':
    case '/vehicles':
      return 'vehicles';
    case '/servicing':
      return 'servicing';
    case '/records':
      return 'records';
    case '/jobcards':
      return 'jobcards';
    case '/itemcodes':
    case '/catalog':
      return 'catalog';
    case '/sheetsetup':
    case '/setup':
      return 'setup';
    default:
      return 'home';
  }
}

export default function App() {
  // Initial settings (prefer ?api= share link, then Vercel VITE_APPS_SCRIPT_URL, then localStorage)
  const [settings, setSettings] = useState<AppSettings>(() => {
    const base = loadSettings();
    const queryUrl = getQueryAppsScriptUrl();
    const envUrl = getEnvAppsScriptUrl();
    const resolvedUrl = queryUrl || envUrl || base.appsScriptUrl;
    return {
      ...base,
      appsScriptUrl: resolvedUrl,
    };
  });

  const [inventorySettings, setInventorySettings] = useState<InventorySettings>(() =>
    loadInventorySettings()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    typeof window !== 'undefined' ? resolveTabFromPath(window.location.pathname) : 'home'
  );
  const isPopStateRef = useRef(false);

  // Keep browser address bar synced with active tab (preserving query/hash like ?api=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const targetPath = TAB_TO_PATH[activeTab];
    const currentPath = window.location.pathname || '/';
    if (currentPath !== targetPath) {
      const nextUrl = `${targetPath}${window.location.search}${window.location.hash}`;
      window.history.pushState({ tab: activeTab }, '', nextUrl);
    }
  }, [activeTab]);

  // Support browser Back / Forward buttons
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const nextTab = resolveTabFromPath(window.location.pathname);
      isPopStateRef.current = true;
      setActiveTab(nextTab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const mobileNavRef = useRef<HTMLElement | null>(null);
  const activeNavIndex = NAV_ITEMS.findIndex((item) => item.id === activeTab);
  const tabSwipeHandlers = useHorizontalTabSwipe(activeNavIndex, NAV_ITEMS.length, (nextIdx) => {
    const next = NAV_ITEMS[nextIdx];
    if (!next) return;
    setActiveTab(next.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Keep the active tab button visible inside the scrollable mobile navigation strip
  useEffect(() => {
    const navEl = mobileNavRef.current;
    if (!navEl) return;
    const activeBtn = navEl.querySelector<HTMLButtonElement>(`[data-tab-id="${activeTab}"]`);
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeTab]);
  const [vehicleRequestedSubView, setVehicleRequestedSubView] = useState<{
    view: 'vehicles' | 'jobcards' | 'fleet' | 'analytics';
    nonce: number;
  } | null>(null);
  const [inventoryRequestedSubView, setInventoryRequestedSubView] = useState<{
    view: 'forecast' | 'fill_rate';
    nonce: number;
  } | null>(null);
  const autoFollowEndDateRef = useRef(true);

  // Daily browser password gate (resets every midnight at 12:00 AM)
  const [isAccessUnlocked, setIsAccessUnlocked] = useState<boolean>(() =>
    isDailyAccessUnlocked()
  );

  // Track user activity across all tabs so unlocked GRV stays open while working (locks after 60m idle)
  useEffect(() => {
    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'mousemove',
      'scroll',
      'touchstart',
    ];
    const onActivity = () => touchGrvSessionActivity();
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onActivity);
      }
    };
  }, []);

  // Direct Google Sheets (Apps Script) payload & loading state
  const [isInitializing, setIsInitializing] = useState(true);
  const [showBootSplash, setShowBootSplash] = useState(true);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [rawPayload, setRawPayload] = useState<DirectSheetPayload | null>(null);
  const isSyncingRef = useRef(false);
  const knownVersionRef = useRef<string | null>(null);
  const lastSignatureRef = useRef<string | null>(null);
  const tabSignaturesRef = useRef<Record<string, string> | null>(null);
  const rawPayloadRef = useRef<DirectSheetPayload | null>(null);
  const supportsVersionRef = useRef<boolean | null>(null);
  const lastSilentFetchAtRef = useRef<number>(0);

  // Parsed datasets
  const [metadata, setMetadata] = useState<SheetMetadata | null>(null);
  const [parsedIssues, setParsedIssues] = useState<ParsedIssueReport | null>(null);
  const [parsedItems, setParsedItems] = useState<ParsedItemList | null>(null);
  const [parsedOpenJobCards, setParsedOpenJobCards] = useState<ParsedOpenJobCards | null>(null);
  const [parsedAceMapping, setParsedAceMapping] = useState<ParsedAceMapping | null>(null);
  const [parsedCurrentStock, setParsedCurrentStock] = useState<ParsedCurrentStock | null>(null);
  const [parsedFleet, setParsedFleet] = useState<ParsedFleetCustomers | null>(null);
  const [parsedRevenue, setParsedRevenue] = useState<ParsedRevenueReport | null>(null);
  const [parsedGrv, setParsedGrv] = useState<ParsedGrvReceipt | null>(null);
  const [parsedAlternativeCode, setParsedAlternativeCode] = useState<ParsedAlternativeCode | null>(null);
  const [parsedModelParts, setParsedModelParts] = useState<ParsedModelPartsMap | null>(null);
  const [parsedPcbu, setParsedPcbu] = useState<ParsedPcbuData | null>(null);
  const [parsedPanchagarhEstimateStock, setParsedPanchagarhEstimateStock] =
    useState<ParsedBranchEstimateStock | null>(null);
  const [parsedTongiEstimateStock, setParsedTongiEstimateStock] =
    useState<ParsedBranchEstimateStock | null>(null);
  const [parsedTongiCurrentStock, setParsedTongiCurrentStock] =
    useState<ParsedCurrentStock | null>(null);
  const [parsedTongiIssues, setParsedTongiIssues] = useState<ParsedIssueReport | null>(null);
  const [parsedTongiOpenJobCards, setParsedTongiOpenJobCards] =
    useState<ParsedOpenJobCards | null>(null);
  const [modelGroups, setModelGroups] = useState<GoodwillModelGroupEntry[]>([]);

  // Local Servicing Kits & drafts (no Firestore)
  const [savedServicingKits, setSavedServicingKits] = useState<Record<string, ServicingModelKit>>(
    () => loadSavedServicingKits()
  );
  const [localServicingDrafts, setLocalServicingDrafts] = useState<
    Record<string, ServicingModelKit>
  >(() => loadLocalServicingDrafts());
  const [servicingIncludeCounterSales, setServicingIncludeCounterSales] = useState(false);

  // Drill-down filters for Issue Records tab
  const [recordItemFilter, setRecordItemFilter] = useState<CanonicalItemName | 'ALL'>('ALL');
  const [recordBucketFilter, setRecordBucketFilter] = useState<ServiceBucket | 'ALL'>('ALL');
  const [recordAceFilter, setRecordAceFilter] = useState<AceCategory | 'ALL'>('ALL');

  // Editable declaration notes (persisted in localStorage)
  const notesScopeKey = settings.spreadsheetId || settings.appsScriptUrl || 'direct';
  const [notes, setNotes] = useState<Record<string, DeclarationNotes>>(() =>
    loadDeclarationNotes(notesScopeKey, settings.startDate, settings.endDate)
  );

  useEffect(() => {
    setNotes(loadDeclarationNotes(notesScopeKey, settings.startDate, settings.endDate));
  }, [notesScopeKey, settings.startDate, settings.endDate]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveInventorySettings(inventorySettings);
  }, [inventorySettings]);

  useEffect(() => {
    saveLocalServicingDrafts(localServicingDrafts);
  }, [localServicingDrafts]);

  const issueDateBounds = useMemo(() => {
    let minIso = '';
    let maxIso = '';
    if (parsedIssues) {
      for (const row of parsedIssues.rawRows) {
        if (!row.isoDate) continue;
        if (!minIso || row.isoDate < minIso) minIso = row.isoDate;
        if (!maxIso || row.isoDate > maxIso) maxIso = row.isoDate;
      }
    }
    return { minIso, maxIso };
  }, [parsedIssues]);

  // Automatically keep Scrap Count's end date synced to the latest date in the Issue Report sheet
  useEffect(() => {
    const latestIso = issueDateBounds.maxIso;
    if (!latestIso || !autoFollowEndDateRef.current) return;
    setSettings((prev) => {
      if (prev.endDate === latestIso) return prev;
      return {
        ...prev,
        startDate: prev.startDate && prev.startDate <= latestIso ? prev.startDate : latestIso,
        endDate: latestIso,
      };
    });
  }, [issueDateBounds.maxIso]);

  const parsePayloadIntoState = useCallback(
    (
      payload: DirectSheetPayload,
      preferred?: Partial<AppSettings>,
      options?: { allowEmptyOverrides?: boolean; changedTabs?: Set<string> }
    ) => {
      const sheetNames = payload.metadata.sheetNames;
      const detected = detectDefaultTabs(sheetNames);
      const allowEmpty = Boolean(options?.allowEmptyOverrides);
      const changed = options?.changedTabs;
      const shouldParse = (tabName: string): boolean => {
        if (!changed) return true;
        return Boolean(tabName && changed.has(tabName));
      };

      const resolveTab = (preferredName: string | undefined, detectedName: string): string => {
        if (allowEmpty && preferredName === '') return '';
        if (preferredName && sheetNames.includes(preferredName)) return preferredName;
        return detectedName;
      };

      const issueTab = resolveTab(preferred?.issueReportTab, detected.issueReportTab);
      const itemTab = resolveTab(preferred?.itemListTab, detected.itemListTab);
      const openJobCardTab = resolveTab(preferred?.openJobCardTab, detected.openJobCardTab);
      const aceMappingTab = resolveTab(preferred?.aceMappingTab, detected.aceMappingTab);
      const currentStockTab = resolveTab(preferred?.currentStockTab, detected.currentStockTab);
      const fleetCustomerTab = resolveTab(preferred?.fleetCustomerTab, detected.fleetCustomerTab);
      const revenueReportTab = resolveTab(preferred?.revenueReportTab, detected.revenueReportTab);
      const grvReceiptTab = resolveTab(preferred?.grvReceiptTab, detected.grvReceiptTab);
      const alternativeCodeTab = resolveTab(
        preferred?.alternativeCodeTab,
        detected.alternativeCodeTab
      );
      const modelPartsTab = resolveTab(preferred?.modelPartsTab, detected.modelPartsTab);
      const pcbuTab = resolveTab(preferred?.pcbuTab, detected.pcbuTab);
      const tongiStockTab = resolveTab(preferred?.tongiStockTab, detected.tongiStockTab);
      const tongiOpenJobCardTab = resolveTab(
        preferred?.tongiOpenJobCardTab,
        detected.tongiOpenJobCardTab
      );
      const tongiIssueReportTab = resolveTab(
        preferred?.tongiIssueReportTab,
        detected.tongiIssueReportTab
      );

      const issueChanged = shouldParse(issueTab);
      const itemChanged = shouldParse(itemTab);
      const openJcChanged = shouldParse(openJobCardTab);
      const aceChanged = shouldParse(aceMappingTab);
      const stockChanged = shouldParse(currentStockTab);
      const fleetChanged = shouldParse(fleetCustomerTab);
      const revenueChanged = shouldParse(revenueReportTab);
      const grvChanged = shouldParse(grvReceiptTab);
      const altChanged = shouldParse(alternativeCodeTab) || stockChanged || issueChanged;
      const modelPartsChanged = shouldParse(modelPartsTab);
      const pcbuChanged = shouldParse(pcbuTab);
      const panchEstimateChanged = stockChanged || issueChanged;
      const tongiStockChanged = shouldParse(tongiStockTab);
      const tongiEstimateChanged = tongiStockChanged || issueChanged;
      const tongiOpenJcChanged = shouldParse(tongiOpenJobCardTab);
      const tongiIssueChanged = shouldParse(tongiIssueReportTab);

      const issueRows = issueTab ? payload.tabs[issueTab] ?? [] : [];
      const itemRows = itemTab ? payload.tabs[itemTab] ?? [] : [];
      const openJobCardRows = openJobCardTab ? payload.tabs[openJobCardTab] ?? null : null;
      const aceMappingRows = aceMappingTab ? payload.tabs[aceMappingTab] ?? null : null;
      const currentStockRows = currentStockTab ? payload.tabs[currentStockTab] ?? null : null;
      const fleetRows = fleetCustomerTab ? payload.tabs[fleetCustomerTab] ?? null : null;
      const revenueRows = revenueReportTab ? payload.tabs[revenueReportTab] ?? null : null;
      const grvRows = grvReceiptTab ? payload.tabs[grvReceiptTab] ?? null : null;
      const altCodeRows = alternativeCodeTab ? payload.tabs[alternativeCodeTab] ?? null : null;
      const modelPartsRows = modelPartsTab ? payload.tabs[modelPartsTab] ?? null : null;
      const pcbuRows = pcbuTab ? payload.tabs[pcbuTab] ?? null : null;
      const tongiStockRows = tongiStockTab ? payload.tabs[tongiStockTab] ?? null : null;
      const tongiOpenJobCardRows = tongiOpenJobCardTab
        ? payload.tabs[tongiOpenJobCardTab] ?? null
        : null;
      const tongiIssueRows = tongiIssueReportTab
        ? payload.tabs[tongiIssueReportTab] ?? null
        : null;

      const nextParsedIssues =
        issueChanged && issueTab ? parseIssueReportTab(issueRows, issueTab) : undefined;
      const nextParsedItems =
        itemChanged && itemTab ? parseItemListTab(itemRows, itemTab) : undefined;
      const nextParsedOpenJobCards =
        openJcChanged
          ? openJobCardRows && openJobCardTab
            ? parseOpenJobCardTab(openJobCardRows, openJobCardTab)
            : null
          : undefined;
      const nextParsedAceMapping =
        aceChanged
          ? aceMappingRows && aceMappingTab
            ? parseAceMappingTab(aceMappingRows, aceMappingTab)
            : null
          : undefined;
      const nextParsedCurrentStock =
        stockChanged
          ? currentStockRows && currentStockTab
            ? parseCurrentStockTab(currentStockRows, currentStockTab)
            : null
          : undefined;
      const nextParsedFleet =
        fleetChanged
          ? fleetRows && fleetCustomerTab
            ? parseFleetCustomerTab(fleetRows, fleetCustomerTab)
            : null
          : undefined;
      const nextParsedRevenue =
        revenueChanged
          ? revenueRows && revenueReportTab
            ? parseRevenueReportTab(revenueRows, revenueReportTab)
            : null
          : undefined;
      const nextParsedGrv =
        grvChanged
          ? grvRows && grvReceiptTab
            ? parseGrvReceiptTab(grvRows, grvReceiptTab)
            : null
          : undefined;

      const effectiveIssues = nextParsedIssues !== undefined ? nextParsedIssues : null;
      const effectiveStock = nextParsedCurrentStock !== undefined ? nextParsedCurrentStock : null;

      setMetadata(payload.metadata);
      if (nextParsedIssues !== undefined) setParsedIssues(nextParsedIssues);
      else if (!issueTab) setParsedIssues(null);
      if (nextParsedItems !== undefined) setParsedItems(nextParsedItems);
      else if (!itemTab) setParsedItems(null);
      if (nextParsedOpenJobCards !== undefined) setParsedOpenJobCards(nextParsedOpenJobCards);
      if (nextParsedAceMapping !== undefined) {
        setParsedAceMapping(nextParsedAceMapping);
        setModelGroups(extractModelGroupMappings(nextParsedAceMapping));
      }
      if (nextParsedCurrentStock !== undefined) setParsedCurrentStock(nextParsedCurrentStock);
      if (nextParsedFleet !== undefined) setParsedFleet(nextParsedFleet);
      if (nextParsedRevenue !== undefined) setParsedRevenue(nextParsedRevenue);
      if (nextParsedGrv !== undefined) setParsedGrv(nextParsedGrv);

      if (altChanged) {
        const nextParsedAltCode =
          altCodeRows && alternativeCodeTab
            ? parseAlternativeCodeTab(
                altCodeRows,
                alternativeCodeTab,
                effectiveStock ?? (currentStockRows && currentStockTab ? parseCurrentStockTab(currentStockRows, currentStockTab) : null),
                effectiveIssues ?? (issueTab ? parseIssueReportTab(issueRows, issueTab) : null)
              )
            : null;
        setParsedAlternativeCode(nextParsedAltCode);
      }

      if (modelPartsChanged) {
        const nextParsedModelParts =
          modelPartsRows && modelPartsTab
            ? parseModelPartsTab(modelPartsRows, modelPartsTab)
            : null;
        setParsedModelParts(nextParsedModelParts);
      } else if (!modelPartsTab) {
        setParsedModelParts(null);
      }

      if (pcbuChanged) {
        const nextParsedPcbu =
          pcbuRows && pcbuTab ? parsePcbuTab(pcbuRows, pcbuTab) : null;
        setParsedPcbu(nextParsedPcbu);
      } else if (!pcbuTab) {
        setParsedPcbu(null);
      }

      if (panchEstimateChanged) {
        const nextParsedPanchagarhEstimateStock =
          currentStockRows && currentStockTab
            ? parseBranchStockForEstimate(
                currentStockRows,
                currentStockTab,
                effectiveIssues ?? (issueTab ? parseIssueReportTab(issueRows, issueTab) : null)
              )
            : null;
        setParsedPanchagarhEstimateStock(nextParsedPanchagarhEstimateStock);
      }

      if (tongiEstimateChanged) {
        const nextParsedTongiEstimateStock =
          tongiStockRows && tongiStockTab
            ? parseBranchStockForEstimate(
                tongiStockRows,
                tongiStockTab,
                effectiveIssues ?? (issueTab ? parseIssueReportTab(issueRows, issueTab) : null)
              )
            : null;
        setParsedTongiEstimateStock(nextParsedTongiEstimateStock);
      }

      if (tongiStockChanged) {
        const nextParsedTongiCurrentStock =
          tongiStockRows && tongiStockTab
            ? parseCurrentStockTab(tongiStockRows, tongiStockTab)
            : null;
        setParsedTongiCurrentStock(nextParsedTongiCurrentStock);
      }

      if (tongiIssueChanged) {
        const nextParsedTongiIssues =
          tongiIssueRows && tongiIssueReportTab
            ? parseIssueReportTab(tongiIssueRows, tongiIssueReportTab)
            : null;
        setParsedTongiIssues(nextParsedTongiIssues);
      }

      if (tongiOpenJcChanged) {
        const nextParsedTongiOpenJobCards =
          tongiOpenJobCardRows && tongiOpenJobCardTab
            ? parseOpenJobCardTab(tongiOpenJobCardRows, tongiOpenJobCardTab)
            : null;
        setParsedTongiOpenJobCards(nextParsedTongiOpenJobCards);
      }

      setLastSyncedAt(payload.fetchedAt ? new Date(payload.fetchedAt) : new Date());

      setSettings((prev) => ({
        ...prev,
        appsScriptUrl: payload.apiUrl,
        spreadsheetId: payload.metadata.spreadsheetId,
        spreadsheetTitle: payload.metadata.title,
        issueReportTab: issueTab,
        itemListTab: itemTab,
        openJobCardTab,
        aceMappingTab,
        currentStockTab,
        fleetCustomerTab,
        revenueReportTab,
        grvReceiptTab,
        alternativeCodeTab,
        modelPartsTab,
        pcbuTab,
        tongiStockTab,
        tongiOpenJobCardTab,
        tongiIssueReportTab,
      }));
    },
    []
  );

  const loadFromAppsScript = useCallback(
    async (
      apiUrl: string,
      preferredTabs?: Partial<AppSettings>,
      options?: { showSuccessNotice?: boolean; silent?: boolean }
    ): Promise<boolean> => {
      if (!apiUrl) return false;
      if (isSyncingRef.current) return false;
      isSyncingRef.current = true;

      if (!options?.silent) {
        setIsLoadingSheet(true);
        setSheetError(null);
        setSyncNotice(null);
      }

      try {
        const incoming = await fetchAllFromAppsScript(apiUrl);
        lastSilentFetchAtRef.current = Date.now();
        if (incoming.version) {
          knownVersionRef.current = incoming.version;
          supportsVersionRef.current = true;
        }

        const existingPayload =
          rawPayloadRef.current && rawPayloadRef.current.apiUrl === apiUrl
            ? rawPayloadRef.current
            : null;
        const { mergedTabs, nextSignatures, changedTabNames } = mergeChangedTabs(
          existingPayload?.tabs ?? null,
          existingPayload ? tabSignaturesRef.current : null,
          incoming.tabs
        );

        const nextSig = computePayloadSignature(mergedTabs);
        const hasAnyTabChange = !existingPayload || changedTabNames.size > 0;
        const isUnchanged = Boolean(
          existingPayload && !hasAnyTabChange && lastSignatureRef.current === nextSig
        );

        const mergedPayload: DirectSheetPayload = {
          metadata: incoming.metadata,
          tabs: mergedTabs,
          fetchedAt: incoming.fetchedAt,
          apiUrl: incoming.apiUrl,
          version: incoming.version ?? existingPayload?.version,
        };

        if (!isUnchanged) {
          lastSignatureRef.current = nextSig;
          tabSignaturesRef.current = nextSignatures;
          rawPayloadRef.current = mergedPayload;
          setRawPayload(mergedPayload);
          parsePayloadIntoState(
            mergedPayload,
            preferredTabs,
            existingPayload ? { changedTabs: changedTabNames } : undefined
          );
          void saveCachedSheetPayload(mergedPayload);
        } else if (existingPayload) {
          // Keep cached tabs intact, just refresh sync metadata & version in cache
          const updatedCached: DirectSheetPayload = {
            ...existingPayload,
            version: mergedPayload.version,
            fetchedAt: mergedPayload.fetchedAt,
          };
          rawPayloadRef.current = updatedCached;
          setLastSyncedAt(new Date(incoming.fetchedAt));
          if (incoming.version && incoming.version !== existingPayload.version) {
            void saveCachedSheetPayload(updatedCached);
          }
        }

        if (options?.showSuccessNotice) {
          if (existingPayload && changedTabNames.size === 0) {
            setSyncNotice({
              type: 'ok',
              text: 'All cached tabs are already up to date.',
            });
          } else if (existingPayload && changedTabNames.size > 0) {
            const list = Array.from(changedTabNames).slice(0, 3).join(', ');
            const extra =
              changedTabNames.size > 3 ? ` +${changedTabNames.size - 3} more` : '';
            setSyncNotice({
              type: 'ok',
              text: `Updated ${changedTabNames.size} changed tab${changedTabNames.size === 1 ? '' : 's'}: ${list}${extra}.`,
            });
          } else {
            setSyncNotice({
              type: 'ok',
              text: `Live data loaded from Google Sheets (${mergedPayload.metadata.sheetNames.length} tabs).`,
            });
          }
        }
        return true;
      } catch (err) {
        if (!options?.silent) {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not load data from the Google Apps Script Web App URL.';
          setSheetError(message);
        }
        return false;
      } finally {
        isSyncingRef.current = false;
        if (!options?.silent) {
          setIsLoadingSheet(false);
        }
      }
    },
    [parsePayloadIntoState]
  );

  // Auto-lock right at 12:00 AM midnight local time or when returning on a new day
  useEffect(() => {
    if (!isAccessUnlocked) return;

    const verifyStillUnlocked = () => {
      if (!isDailyAccessUnlocked()) {
        setIsAccessUnlocked(false);
      }
    };

    const timerId = window.setTimeout(verifyStillUnlocked, getMsUntilNextMidnight());
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        verifyStillUnlocked();
      }
    };
    const handleFocus = () => verifyStillUnlocked();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isAccessUnlocked]);

  // Boot: hydrate IndexedDB cache immediately so force reloads and offline opens are instant
  // and smooth, then check the live sheet version and merge ONLY changed tabs without wiping cache.
  useEffect(() => {
    if (!isAccessUnlocked) return;

    let active = true;
    const boot = async () => {
      const targetUrl = settingsRef.current.appsScriptUrl;
      const currentSettings = settingsRef.current;

      // 1) Instant local cache hydration (smooth offline startup + fast force reload)
      const cached = await loadCachedSheetPayload();
      if (!active) return;

      const hasMatchingCache = Boolean(cached && (!targetUrl || cached.apiUrl === targetUrl));
      if (hasMatchingCache && cached) {
        rawPayloadRef.current = cached;
        tabSignaturesRef.current = computeTabSignaturesMap(cached.tabs);
        lastSignatureRef.current = computePayloadSignature(cached.tabs);
        knownVersionRef.current = cached.version ?? null;
        setRawPayload(cached);
        parsePayloadIntoState(cached, currentSettings);
        setIsInitializing(false);
      }

      if (!targetUrl) {
        setIsInitializing(false);
        return;
      }

      // 2) If offline, stay happily on cached data
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsInitializing(false);
        return;
      }

      // 3) If we have cache, check lightweight version first to skip redundant full download
      if (hasMatchingCache && cached) {
        try {
          const check = await fetchSheetVersion(targetUrl);
          if (!active) return;
          if (check.supported && check.version) {
            supportsVersionRef.current = true;
            if (check.version === knownVersionRef.current) {
              lastSilentFetchAtRef.current = Date.now();
              return;
            }
          } else {
            supportsVersionRef.current = false;
          }
        } catch {
          // Keep cached data seamlessly when network/API is briefly unreachable
          return;
        }
        // Incrementally merge only changed tabs silently in the background
        await loadFromAppsScript(targetUrl, settingsRef.current, { silent: true });
        return;
      }

      // 4) Cold start (no cache yet): load full sheet once and store in IndexedDB
      await loadFromAppsScript(targetUrl, currentSettings);
      if (!active) return;
      setIsInitializing(false);
    };
    void boot();
    return () => {
      active = false;
    };
    // Trigger on initial unlocked mount (and right after unlocking)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAccessUnlocked]);

  // Keep live settings ref for background auto-sync without resetting intervals
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Automatic silent background sync whenever the Google Sheet changes
  useEffect(() => {
    if (!isAccessUnlocked) return;
    const apiUrl = settings.appsScriptUrl;
    if (!apiUrl) return;

    let cancelled = false;

    const checkForUpdates = async (forceFullFallback = false) => {
      if (cancelled || isSyncingRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      // Fast path: check lightweight ?action=version first when supported
      if (supportsVersionRef.current !== false) {
        try {
          const check = await fetchSheetVersion(apiUrl);
          if (cancelled) return;
          if (check.supported && check.version) {
            supportsVersionRef.current = true;
            if (check.version !== knownVersionRef.current) {
              await loadFromAppsScript(apiUrl, settingsRef.current, { silent: true });
              return;
            }
          } else {
            supportsVersionRef.current = false;
          }
        } catch {
          // Transient error — continue to safety fallback check on next tick
          return;
        }
      }

      // Safety fallback: even if version trigger didn't fire (e.g. formula/paste/older script),
      // silently refresh every 25s (or immediately on focus/tab return) and only re-render on actual changes.
      const elapsed = Date.now() - lastSilentFetchAtRef.current;
      if (forceFullFallback || elapsed >= 25000) {
        await loadFromAppsScript(apiUrl, settingsRef.current, { silent: true });
      }
    };

    const intervalId = window.setInterval(() => {
      void checkForUpdates(false);
    }, 10000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(true);
      }
    };
    const handleFocus = () => {
      void checkForUpdates(true);
    };
    const handleOnline = () => {
      void checkForUpdates(true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [isAccessUnlocked, settings.appsScriptUrl, loadFromAppsScript]);

  const handleConnectApiUrl = async (apiUrl: string) => {
    setSettings((prev) => ({ ...prev, appsScriptUrl: apiUrl }));
    const ok = await loadFromAppsScript(apiUrl, undefined, { showSuccessNotice: true });
    if (ok) {
      setActiveTab('home');
    }
  };

  const handleRefresh = async () => {
    if (!settings.appsScriptUrl) {
      setActiveTab('setup');
      return;
    }
    await loadFromAppsScript(settings.appsScriptUrl, settings, { showSuccessNotice: true });
  };

  const handleUpdateTabsAndSync = async (updates: Partial<AppSettings>) => {
    const nextSettings = { ...settings, ...updates };
    setSettings(nextSettings);
    if (rawPayload) {
      parsePayloadIntoState(rawPayload, nextSettings, { allowEmptyOverrides: true });
      setSyncNotice({
        type: 'ok',
        text: 'Tab mappings applied.',
      });
      return;
    }
    if (nextSettings.appsScriptUrl) {
      await loadFromAppsScript(nextSettings.appsScriptUrl, nextSettings, {
        showSuccessNotice: true,
      });
    }
  };

  const handleDisconnectSheet = () => {
    setRawPayload(null);
    setMetadata(null);
    setParsedIssues(null);
    setParsedItems(null);
    setParsedOpenJobCards(null);
    setParsedAceMapping(null);
    setParsedCurrentStock(null);
    setParsedFleet(null);
    setParsedRevenue(null);
    setParsedGrv(null);
    setParsedAlternativeCode(null);
    setParsedModelParts(null);
    setParsedPcbu(null);
    setParsedPanchagarhEstimateStock(null);
    setParsedTongiEstimateStock(null);
    setParsedTongiCurrentStock(null);
    setParsedTongiIssues(null);
    setParsedTongiOpenJobCards(null);
    setModelGroups([]);
    setLastSyncedAt(null);
    setSheetError(null);
    setSyncNotice(null);
    knownVersionRef.current = null;
    lastSignatureRef.current = null;
    tabSignaturesRef.current = null;
    rawPayloadRef.current = null;
    supportsVersionRef.current = null;
    lastSilentFetchAtRef.current = 0;
    void clearCachedSheetPayload();
    setSettings((prev) => ({
      ...prev,
      appsScriptUrl: '',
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
      modelPartsTab: '',
      pcbuTab: '',
      tongiStockTab: '',
      tongiOpenJobCardTab: '',
      tongiIssueReportTab: '',
    }));
    setActiveTab('setup');
  };

  const handleUpdateNote = (rowKey: string, field: keyof DeclarationNotes, value: string) => {
    setNotes((prev) => {
      const next: Record<string, DeclarationNotes> = {
        ...prev,
        [rowKey]: {
          declared: prev[rowKey]?.declared ?? '',
          remarks: prev[rowKey]?.remarks ?? '',
          [field]: value,
        },
      };
      saveDeclarationNotes(notesScopeKey, settings.startDate, settings.endDate, next);
      return next;
    });
  };

  const report = useMemo(() => {
    if (!parsedIssues || !parsedItems) return null;
    return computeReport(
      parsedIssues,
      parsedItems,
      settings.startDate,
      settings.endDate,
      settings.multiplyOilByPackSize,
      parsedOpenJobCards,
      parsedAceMapping
    );
  }, [
    parsedIssues,
    parsedItems,
    parsedOpenJobCards,
    parsedAceMapping,
    settings.startDate,
    settings.endDate,
    settings.multiplyOilByPackSize,
  ]);

  const inventoryReport = useMemo(() => {
    if (!parsedCurrentStock && !parsedIssues) return null;
    return computeInventoryReport(
      parsedCurrentStock,
      parsedIssues,
      parsedOpenJobCards,
      inventorySettings
    );
  }, [parsedCurrentStock, parsedIssues, parsedOpenJobCards, inventorySettings]);

  const homeFpInventoryReport = useMemo(() => {
    if (!parsedCurrentStock && !parsedIssues) return null;
    if (inventorySettings.itemScope === 'parts' && inventorySettings.purchaseType === 'FP') {
      return inventoryReport;
    }
    return computeInventoryReport(parsedCurrentStock, parsedIssues, parsedOpenJobCards, {
      ...inventorySettings,
      itemScope: 'parts',
      purchaseType: 'FP',
    });
  }, [parsedCurrentStock, parsedIssues, parsedOpenJobCards, inventorySettings, inventoryReport]);

  const homeLubricantInventoryReport = useMemo(() => {
    if (!parsedCurrentStock && !parsedIssues) return null;
    if (inventorySettings.itemScope === 'lubricant') {
      return inventoryReport;
    }
    return computeInventoryReport(parsedCurrentStock, parsedIssues, parsedOpenJobCards, {
      ...inventorySettings,
      itemScope: 'lubricant',
      purchaseType: 'ALL',
    });
  }, [parsedCurrentStock, parsedIssues, parsedOpenJobCards, inventorySettings, inventoryReport]);

  const vehicleReport = useMemo(() => {
    if (!parsedOpenJobCards) return null;
    return computeVehicleReport(parsedOpenJobCards, parsedIssues, parsedCurrentStock);
  }, [parsedOpenJobCards, parsedIssues, parsedCurrentStock]);

  const fleetReport = useMemo(
    () => buildFleetReport(parsedFleet, vehicleReport),
    [parsedFleet, vehicleReport]
  );

  const homeGoodwill = useMemo(() => {
    if (!parsedRevenue || parsedRevenue.entries.length === 0) {
      return { report: null, periodLabel: '', periodShort: '' };
    }
    const maxIso = parsedRevenue.maxIsoDate ?? '';
    const latestMonth = maxIso.length >= 7 ? maxIso.slice(0, 7) : '';
    const bounds = latestMonth
      ? getMonthDateBounds(latestMonth)
      : {
          startDate: parsedRevenue.minIsoDate ?? '',
          endDate: parsedRevenue.maxIsoDate ?? '',
        };
    const gw = buildGoodwillReport({
      parsedRevenue,
      openJobCards: parsedOpenJobCards,
      aceMapping: parsedAceMapping,
      storedModelGroups: modelGroups,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      adjustments: loadGoodwillAdjustments(),
    });
    const periodLabel = latestMonth
      ? formatGoodwillPeriodLabel('month', latestMonth, bounds.startDate, bounds.endDate)
      : formatGoodwillPeriodLabel('range', '', bounds.startDate, bounds.endDate);
    const periodShort = latestMonth
      ? formatShortMonth(latestMonth)
      : bounds.startDate && bounds.endDate
        ? `${formatDisplayDate(bounds.startDate)} – ${formatDisplayDate(bounds.endDate)}`
        : '';
    return { report: gw, periodLabel, periodShort };
  }, [parsedRevenue, parsedOpenJobCards, parsedAceMapping, modelGroups]);

  const servicingDataset = useMemo(
    () =>
      buildServicingDataset({
        parsedOpenJobCards,
        parsedIssues,
        parsedItems,
        parsedCurrentStock,
        includeCounterSales: servicingIncludeCounterSales,
      }),
    [
      parsedOpenJobCards,
      parsedIssues,
      parsedItems,
      parsedCurrentStock,
      servicingIncludeCounterSales,
    ]
  );

  const handleSaveServicingKit = useCallback(
    async (kit: Omit<ServicingModelKit, 'updatedAt'>) => {
      const saved = await saveServicingModelKit(kit);
      setSavedServicingKits((prev) => ({ ...prev, [saved.modelKey]: saved }));
    },
    []
  );

  const handleDeleteServicingKit = useCallback(async (modelKey: string) => {
    await deleteServicingModelKit(modelKey);
    setSavedServicingKits((prev) => {
      const next = { ...prev };
      delete next[modelKey];
      return next;
    });
  }, []);

  const handleUpdateLocalServicingDraft = useCallback((kit: ServicingModelKit) => {
    setLocalServicingDrafts((prev) => ({ ...prev, [kit.modelKey]: kit }));
  }, []);

  const handleClearLocalServicingDraft = useCallback((modelKey: string) => {
    setLocalServicingDrafts((prev) => {
      if (!(modelKey in prev)) return prev;
      const next = { ...prev };
      delete next[modelKey];
      return next;
    });
  }, []);

  const handleDrillDown = (filter: {
    item: CanonicalItemName | 'ALL';
    bucket: ServiceBucket | 'ALL';
    ace: AceCategory | 'ALL';
  }) => {
    setRecordItemFilter(filter.item);
    setRecordBucketFilter(filter.bucket);
    setRecordAceFilter(filter.ace);
    setActiveTab('records');
  };

  const handleExportCsv = () => {
    if (!report) return;
    const csv = buildDeclarationCsv(
      report,
      settings.workshopName,
      settings.startDate,
      settings.endDate,
      notes
    );
    const filename = `scrap-disposal-${settings.startDate}-to-${settings.endDate}.csv`;
    triggerCsvDownload(filename, csv);
  };

  const handleHomeNavigate = useCallback((tab: HomeNavTarget) => {
    if (tab === 'fleet') {
      setVehicleRequestedSubView({ view: 'fleet', nonce: Date.now() });
      setActiveTab('vehicles');
      return;
    }
    if (tab === 'stock_alerts_parts') {
      setInventorySettings((prev) => ({
        ...prev,
        itemScope: 'parts',
        purchaseType: 'FP',
      }));
      setInventoryRequestedSubView({ view: 'forecast', nonce: Date.now() });
      setActiveTab('inventory');
      return;
    }
    if (tab === 'stock_alerts_lubricants') {
      setInventorySettings((prev) => ({
        ...prev,
        itemScope: 'lubricant',
        purchaseType: 'ALL',
      }));
      setInventoryRequestedSubView({ view: 'forecast', nonce: Date.now() });
      setActiveTab('inventory');
      return;
    }
    if (tab === 'fill_rate') {
      setInventorySettings((prev) => ({
        ...prev,
        itemScope: 'parts',
        purchaseType: 'FP',
      }));
      setInventoryRequestedSubView({ view: 'fill_rate', nonce: Date.now() });
      setActiveTab('inventory');
      return;
    }
    if (tab === 'fill_rate_lubricants') {
      setInventorySettings((prev) => ({
        ...prev,
        itemScope: 'lubricant',
        purchaseType: 'ALL',
      }));
      setInventoryRequestedSubView({ view: 'fill_rate', nonce: Date.now() });
      setActiveTab('inventory');
      return;
    }
    setActiveTab(tab);
  }, []);

  const activeScrapLot = useMemo<'lot1' | 'lot2' | 'lot3' | 'lot4' | 'all' | 'custom'>(() => {
    const min = issueDateBounds.minIso || report?.dateBounds.minIso || '';
    const max = issueDateBounds.maxIso || report?.dateBounds.maxIso || '';
    if (
      settings.startDate === '2026-11-20' &&
      (!max || !settings.endDate || settings.endDate === max)
    ) {
      return 'lot4';
    }
    if (settings.startDate === '2026-09-16' && settings.endDate === '2026-11-19') {
      return 'lot3';
    }
    if (settings.startDate === '2026-07-01' && settings.endDate === '2026-09-15') {
      return 'lot2';
    }
    if (settings.endDate === '2026-06-30' && (!min || settings.startDate === min)) {
      return 'lot1';
    }
    if (min && max && settings.startDate === min && settings.endDate === max) {
      return 'all';
    }
    return 'custom';
  }, [settings.startDate, settings.endDate, issueDateBounds, report?.dateBounds]);

  const applyPresetRange = (preset: 'lot1' | 'lot2' | 'lot3' | 'lot4' | 'allSheet') => {
    const min = issueDateBounds.minIso || report?.dateBounds.minIso || '2026-01-01';
    const max = issueDateBounds.maxIso || report?.dateBounds.maxIso || toIsoDate(new Date());
    if (preset === 'lot1') {
      autoFollowEndDateRef.current = false;
      setSettings((prev) => ({ ...prev, startDate: min, endDate: '2026-06-30' }));
      return;
    }
    if (preset === 'lot2') {
      autoFollowEndDateRef.current = false;
      setSettings((prev) => ({ ...prev, startDate: '2026-07-01', endDate: '2026-09-15' }));
      return;
    }
    if (preset === 'lot3') {
      autoFollowEndDateRef.current = false;
      setSettings((prev) => ({ ...prev, startDate: '2026-09-16', endDate: '2026-11-19' }));
      return;
    }
    if (preset === 'lot4') {
      autoFollowEndDateRef.current = true;
      setSettings((prev) => ({ ...prev, startDate: '2026-11-20', endDate: max }));
      return;
    }
    if (preset === 'allSheet') {
      autoFollowEndDateRef.current = true;
      setSettings((prev) => ({
        ...prev,
        startDate: min,
        endDate: max,
      }));
    }
  };

  const hasAnyData = Boolean(
    parsedIssues || parsedItems || parsedCurrentStock || parsedOpenJobCards || parsedRevenue || parsedGrv
  );
  const isBootReady = !isInitializing && (!settings.appsScriptUrl || hasAnyData || !isLoadingSheet);
  const hasSheetData = Boolean(report && parsedItems && parsedIssues);

  if (!isAccessUnlocked) {
    return (
      <PasswordGateScreen
        onUnlocked={() => {
          setIsInitializing(true);
          setShowBootSplash(true);
          setIsAccessUnlocked(true);
        }}
      />
    );
  }

  return (
    <>
      {isInitializing ? (
        <div className="min-h-screen bg-[#05080f]" />
      ) : !settings.appsScriptUrl && !hasAnyData ? (
        <SignedOutScreen
          initialUrl={settings.appsScriptUrl}
          onConnect={handleConnectApiUrl}
          isLoading={isLoadingSheet}
          error={sheetError}
        />
      ) : (
        <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      {/* Top Bar — clean 3-zone contract */}
      <header className="no-print sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 lg:gap-4 overflow-x-clip">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('home');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          PTS Panchagrah
        </a>

        <div className="hidden md:flex flex-1 items-center justify-center gap-2 lg:gap-3 min-w-0">
          <HeaderExcavatorDiorama variant="sand" />
          <nav className="flex items-center gap-4 lg:gap-5 text-sm font-medium shrink-0">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1e40af] text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
          <HeaderExcavatorDiorama variant="stone" />
        </div>

        {/* Subtle icon-only refresh action (auto-sync runs silently in background) */}
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isLoadingSheet}
          aria-label="Refresh data"
          title="Refresh data"
          className="inline-flex items-center justify-center w-9 h-9 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`w-4 h-4 ${isLoadingSheet ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </header>

      {/* Mobile navigation strip */}
      <nav
        ref={mobileNavRef}
        aria-label="Mobile navigation"
        className="no-print md:hidden bg-white border-b border-slate-200 overflow-x-auto"
      >
        <div className="flex items-center px-3 gap-1 min-w-max">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                data-tab-id={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-3 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-[#1e40af] text-[#1e40af]'
                    : 'border-transparent text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main
        id="top"
        {...tabSwipeHandlers}
        className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5"
      >
        {/* Sync Feedback */}
        {syncNotice && (
          <div
            role="status"
            className={`no-print rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 ${
              syncNotice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{syncNotice.text}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Global Date Range Picker Bar (Scrap Count views only) */}
        {activeTab !== 'home' &&
          activeTab !== 'itemsearch' &&
          activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'inventory' &&
          activeTab !== 'grv' &&
          activeTab !== 'estimate' &&
          activeTab !== 'daily' &&
          activeTab !== 'vehicles' &&
          activeTab !== 'servicing' &&
          activeTab !== 'records' && (
            <section className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <Calendar className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
                    <span className="font-medium text-slate-700">Report Duration</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDisplayDate(settings.startDate)} to {formatDisplayDate(settings.endDate)}
                    </span>
                    {activeScrapLot === 'lot4' && (
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded border border-amber-200 bg-amber-50 text-amber-800">
                        4th Lot · Pending
                      </span>
                    )}
                    {(activeScrapLot === 'lot1' ||
                      activeScrapLot === 'lot2' ||
                      activeScrapLot === 'lot3') && (
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded border border-emerald-200 bg-emerald-50 text-emerald-800">
                        {activeScrapLot === 'lot1'
                          ? '1st Lot'
                          : activeScrapLot === 'lot2'
                            ? '2nd Lot'
                            : '3rd Lot'}{' '}
                        · Sent
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <span className="w-10 shrink-0 font-medium">From</span>
                      <input
                        type="date"
                        value={settings.startDate}
                        max={settings.endDate || undefined}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, startDate: e.target.value }))
                        }
                        className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] w-full sm:w-auto"
                      />
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <span className="w-10 shrink-0 font-medium sm:w-auto sm:ml-1">To</span>
                      <input
                        type="date"
                        value={settings.endDate}
                        min={settings.startDate || undefined}
                        onChange={(e) => {
                          autoFollowEndDateRef.current = false;
                          setSettings((prev) => ({ ...prev, endDate: e.target.value }));
                        }}
                        className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] w-full sm:w-auto"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPresetRange('lot1')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeScrapLot === 'lot1'
                        ? 'bg-[#1e40af] text-white border-[#1e40af]'
                        : 'text-slate-700 bg-slate-100 border-transparent hover:bg-slate-200'
                    }`}
                  >
                    1st Lot · to 30 Jun
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('lot2')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeScrapLot === 'lot2'
                        ? 'bg-[#1e40af] text-white border-[#1e40af]'
                        : 'text-slate-700 bg-slate-100 border-transparent hover:bg-slate-200'
                    }`}
                  >
                    2nd Lot · 1 Jul–15 Sep
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('lot3')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeScrapLot === 'lot3'
                        ? 'bg-[#1e40af] text-white border-[#1e40af]'
                        : 'text-slate-700 bg-slate-100 border-transparent hover:bg-slate-200'
                    }`}
                  >
                    3rd Lot · 16 Sep–19 Nov
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('lot4')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeScrapLot === 'lot4'
                        ? 'bg-[#1e40af] text-white border-[#1e40af]'
                        : 'text-amber-900 bg-amber-50 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    4th Lot · Pending
                  </button>
                  {issueDateBounds.minIso && issueDateBounds.maxIso && (
                    <button
                      type="button"
                      onClick={() => applyPresetRange('allSheet')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeScrapLot === 'all'
                          ? 'bg-[#1e40af] text-white border-[#1e40af]'
                          : 'text-[#1e40af] bg-blue-50 border-blue-200 hover:bg-blue-100'
                      }`}
                    >
                      All Dates
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

        {/* Inline Error Banner (shown only when no data is loaded yet or inside Setup) */}
        {sheetError && activeTab !== 'setup' && !hasAnyData && (
          <div
            role="alert"
            className="no-print rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
          >
            <span>{sheetError}</span>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className="text-xs font-semibold text-red-900 underline self-start sm:self-auto cursor-pointer"
            >
              Open Sheet Setup
            </button>
          </div>
        )}

        {/* Home Overview Command Center */}
        {activeTab === 'home' && (
          <HomeDashboard
            workshopName={settings.workshopName}
            startDate={settings.startDate}
            endDate={settings.endDate}
            scrapReport={report}
            fpInventoryReport={homeFpInventoryReport}
            lubricantInventoryReport={homeLubricantInventoryReport}
            parsedIssues={parsedIssues}
            parsedOpenJobCards={parsedOpenJobCards}
            vehicleReport={vehicleReport}
            fleetReport={fleetReport}
            goodwillReport={homeGoodwill.report}
            goodwillPeriodShort={homeGoodwill.periodShort}
            servicingDataset={servicingDataset}
            savedServicingKits={savedServicingKits}
            onNavigate={handleHomeNavigate}
          />
        )}

        {/* Smart Item Search View */}
        {activeTab === 'itemsearch' && (
          <ItemSearchDashboard
            parsedCurrentStock={parsedCurrentStock}
            parsedIssues={parsedIssues}
            parsedOpenJobCards={parsedOpenJobCards}
            parsedTongiStock={parsedTongiCurrentStock}
            parsedTongiIssues={parsedTongiIssues}
            parsedTongiOpenJobCards={parsedTongiOpenJobCards}
            currentStockTabName={settings.currentStockTab || 'Current Stock'}
            tongiStockTabName={settings.tongiStockTab || 'Tongi_Stock'}
            issueReportTabName={settings.issueReportTab || 'Issue Report'}
            openJobCardTabName={settings.openJobCardTab || 'All Open JobCard'}
            tongiIssueReportTabName={settings.tongiIssueReportTab || 'Issue Report (Tongi)'}
            tongiOpenJobCardTabName={settings.tongiOpenJobCardTab || 'All Open JobCard (Tongi)'}
            isLoading={isLoadingSheet}
            onOpenSetup={() => setActiveTab('setup')}
          />
        )}

        {/* Sheet Setup View */}
        {activeTab === 'setup' && (
          <SheetSetupPanel
            settings={settings}
            metadata={metadata}
            issueHeaderStatus={parsedIssues?.headerStatus ?? null}
            itemHeaderStatus={parsedItems?.headerStatus ?? null}
            openJobCardHeaderStatus={parsedOpenJobCards?.headerStatus ?? null}
            aceMappingHeaderStatus={parsedAceMapping?.headerStatus ?? null}
            currentStockHeaderStatus={parsedCurrentStock?.headerStatus ?? null}
            revenueHeaderStatus={parsedRevenue?.headerStatus ?? null}
            grvHeaderStatus={parsedGrv?.headerStatus ?? null}
            alternativeCodeHeaderStatus={parsedAlternativeCode?.headerStatus ?? null}
            tongiStockHeaderStatus={parsedTongiEstimateStock?.headerStatus ?? null}
            tongiOpenJobCardHeaderStatus={parsedTongiOpenJobCards?.headerStatus ?? null}
            tongiIssueReportHeaderStatus={parsedTongiIssues?.headerStatus ?? null}
            currentStockMeta={
              parsedCurrentStock
                ? {
                    stockUpdatedAt: parsedCurrentStock.stockUpdatedAt,
                    warehouseUpdatedAt: parsedCurrentStock.warehouseUpdatedAt,
                  }
                : null
            }
            lookupDiagnostics={report?.lookupDiagnostics ?? null}
            isLoading={isLoadingSheet}
            error={sheetError}
            onConnectApiUrl={handleConnectApiUrl}
            onUpdateTabsAndSync={handleUpdateTabsAndSync}
            onDisconnectSheet={handleDisconnectSheet}
            onUpdateWorkshopSettings={(updates) =>
              setSettings((prev) => ({ ...prev, ...updates }))
            }
          />
        )}

        {/* Inventory View */}
        {activeTab === 'inventory' && (
          <InventoryDashboard
            report={inventoryReport}
            hasCurrentStock={Boolean(parsedCurrentStock)}
            inventorySettings={inventorySettings}
            onUpdateSettings={(updates) =>
              setInventorySettings((prev) => ({ ...prev, ...updates }))
            }
            onOpenSetup={() => setActiveTab('setup')}
            requestedSubView={inventoryRequestedSubView}
          />
        )}

        {/* GRV Receipt View */}
        {activeTab === 'grv' && (
          <GrvDashboard
            workshopName={settings.workshopName}
            parsedGrv={parsedGrv}
            parsedCurrentStock={parsedCurrentStock}
            parsedIssues={parsedIssues}
            isLoading={isLoadingSheet}
            onOpenSetup={() => setActiveTab('setup')}
          />
        )}

        {/* Vehicle Repair Estimate Builder View */}
        {activeTab === 'estimate' && (
          <EstimateDashboard
            parsedAlternativeCode={parsedAlternativeCode}
            parsedModelParts={parsedModelParts}
            parsedPcbu={parsedPcbu}
            parsedCurrentStock={parsedCurrentStock}
            panchagarhBranchStock={parsedPanchagarhEstimateStock}
            tongiBranchStock={parsedTongiEstimateStock}
            parsedIssues={parsedIssues}
            parsedOpenJobCards={parsedOpenJobCards}
            tongiOpenJobCards={parsedTongiOpenJobCards}
            onOpenSetup={() => setActiveTab('setup')}
          />
        )}

        {/* Daily VAT Calculator View */}
        {activeTab === 'daily' && <DailyDashboard />}

        {/* Vehicle Info View */}
        {activeTab === 'vehicles' && (
          <VehicleInfoDashboard
            report={vehicleReport}
            fleetReport={fleetReport}
            isLoadingFleet={isLoadingSheet}
            fleetUpdatedAt={parsedFleet ? lastSyncedAt : null}
            isSignedIn={true}
            isAdmin={true}
            isLoading={isLoadingSheet}
            onSignIn={() => setActiveTab('setup')}
            onOpenSetup={() => setActiveTab('setup')}
            lastUpdatedAt={lastSyncedAt}
            requestedSubView={vehicleRequestedSubView}
          />
        )}

        {/* Servicing View */}
        {activeTab === 'servicing' && (
          <ServicingDashboard
            dataset={servicingDataset}
            savedKits={savedServicingKits}
            localDrafts={localServicingDrafts}
            includeCounterSales={servicingIncludeCounterSales}
            onToggleIncludeCounterSales={setServicingIncludeCounterSales}
            isAdmin={true}
            isLoadingKits={false}
            onSaveKitCloud={handleSaveServicingKit}
            onDeleteKitCloud={handleDeleteServicingKit}
            onUpdateLocalDraft={handleUpdateLocalServicingDraft}
            onClearLocalDraft={handleClearLocalServicingDraft}
            onOpenSetup={() => setActiveTab('setup')}
            openJobCards={parsedOpenJobCards}
          />
        )}

        {/* Sales GoodWill View */}
        {activeTab === 'salesgoodwill' && (
          <SalesGoodwillView
            parsedRevenue={parsedRevenue}
            openJobCards={parsedOpenJobCards}
            aceMapping={parsedAceMapping}
            storedModelGroups={modelGroups}
            workshopName={settings.workshopName}
            isAdmin={true}
            isLoading={isLoadingSheet}
            lastUpdatedAt={parsedRevenue ? lastSyncedAt : null}
            onOpenSetup={() => setActiveTab('setup')}
            onRefreshData={() => void handleRefresh()}
          />
        )}

        {/* Empty state when URL is configured but no data loaded yet */}
        {activeTab !== 'home' &&
          activeTab !== 'itemsearch' &&
          activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'inventory' &&
          activeTab !== 'grv' &&
          activeTab !== 'estimate' &&
          activeTab !== 'daily' &&
          activeTab !== 'vehicles' &&
          activeTab !== 'servicing' &&
          activeTab !== 'records' &&
          !hasSheetData &&
          !isLoadingSheet && (
            <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <h2 className="text-base font-semibold text-slate-900">No Sheet Data Loaded</h2>
              <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                Open Sheet Setup to connect or verify your Google Apps Script Web App URL and tab
                names.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('setup')}
                className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
              >
                Open Sheet Setup
              </button>
            </section>
          )}

        {/* Loading Skeleton */}
        {activeTab !== 'home' &&
          activeTab !== 'itemsearch' &&
          activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'grv' &&
          activeTab !== 'estimate' &&
          activeTab !== 'daily' &&
          activeTab !== 'vehicles' &&
          activeTab !== 'servicing' &&
          activeTab !== 'records' &&
          isLoadingSheet &&
          !hasSheetData && (
            <div className="space-y-4 animate-pulse">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl" />
            </div>
          )}

        {/* Dashboard View */}
        {activeTab === 'dashboard' && report && (
          <div className="space-y-5">
            <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">Total Job Cards</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {report.kpis.uniqueJobCards.toLocaleString('en-US')}
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  Free {report.kpis.freeJobCards} · Chg {report.kpis.chargeableJobCards}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">Engine Oil Issued</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {formatQty(report.kpis.totalOilLiters)}{' '}
                  <span className="text-sm font-medium text-slate-500">Ltr</span>
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  ACE {formatQty(report.kpis.aceOilLiters)} · Non{' '}
                  {formatQty(report.kpis.nonAceOilLiters)}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">Filters Issued</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {formatQty(report.kpis.totalFiltersIssued)}{' '}
                  <span className="text-sm font-medium text-slate-500">Nos</span>
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  Air{' '}
                  {formatQty(
                    report.rows.airFilterPrimary.totalQty +
                      report.rows.airFilterSecondary.totalQty
                  )}{' '}
                  · Fuel {formatQty(report.rows.fuelFilter.totalQty)} · Oil{' '}
                  {formatQty(report.rows.oilFilter.totalQty)}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">
                  {report.kpis.totalAmount > 0 ? 'Matched Issue Amount' : 'Matched Issue Lines'}
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {report.kpis.totalAmount > 0
                    ? formatAmount(report.kpis.totalAmount)
                    : report.kpis.matchedLineItems.toLocaleString('en-US')}
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  {report.kpis.matchedLineItems} matched of {report.issueReportTotalRows} rows
                </div>
              </div>
            </div>

            <DeclarationTable
              report={report}
              workshopName={settings.workshopName}
              startDate={settings.startDate}
              endDate={settings.endDate}
              notes={notes}
              onUpdateNote={handleUpdateNote}
              onDrillDown={handleDrillDown}
              onExportCsv={handleExportCsv}
              onPrint={() =>
                printWithFilename(
                  `Scrap-Disposal-${settings.workshopName || 'Workshop'}-${settings.startDate}-to-${settings.endDate}`,
                  40
                )
              }
              multiplyOilByPackSize={settings.multiplyOilByPackSize}
              readOnly={false}
            />

            <BreakdownCharts report={report} />

            {report.kpis.matchedLineItems === 0 &&
              report.dateBounds.minIso &&
              report.dateBounds.maxIso && (
                <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs sm:text-sm text-slate-700">
                  <span>
                    No tracked items matched {formatDisplayDate(settings.startDate)} to{' '}
                    {formatDisplayDate(settings.endDate)}. Available dates run from{' '}
                    <strong className="font-mono tabular-nums">
                      {formatDisplayDate(report.dateBounds.minIso)}
                    </strong>{' '}
                    to{' '}
                    <strong className="font-mono tabular-nums">
                      {formatDisplayDate(report.dateBounds.maxIso)}
                    </strong>
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('allSheet')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Use Full Sheet Range
                  </button>
                </div>
              )}
          </div>
        )}

        {/* Issue Report & Records View */}
        {activeTab === 'records' && (
          <IssueRecordsView
            parsedIssues={parsedIssues}
            parsedCurrentStock={parsedCurrentStock}
            matchedIssues={report?.matchedIssues}
            itemFilter={recordItemFilter}
            bucketFilter={recordBucketFilter}
            aceFilter={recordAceFilter}
            onChangeItemFilter={setRecordItemFilter}
            onChangeBucketFilter={setRecordBucketFilter}
            onChangeAceFilter={setRecordAceFilter}
            onOpenSetup={() => setActiveTab('setup')}
          />
        )}

        {/* Job Cards View */}
        {activeTab === 'jobcards' && report && <JobCardsView jobCards={report.jobCards} />}

        {/* Item Codes Catalog View */}
        {activeTab === 'catalog' && report && parsedItems && (
          <ItemCatalogView entries={parsedItems.entries} report={report} />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="no-print border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
          <div>
            Workshop: <span className="text-slate-700 font-medium">{settings.workshopName}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {FOOTER_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#1e40af] font-semibold underline underline-offset-4'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </footer>

      <FloatingChatWidget />
    </div>
      )}

      {showBootSplash && (
        <SpeedometerBootLoader
          isReady={isBootReady}
          onComplete={() => setShowBootSplash(false)}
          brandText="PTS-A Panchagrah"
        />
      )}
    </>
  );
}
