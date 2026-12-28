import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Globe,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  buildShareableAppUrl,
  clearCachedSheetPayload,
  detectDefaultTabs,
  fetchAllFromAppsScript,
  getEnvAppsScriptUrl,
  getQueryAppsScriptUrl,
  loadCachedSheetPayload,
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
import {
  buildFleetReport,
  parseFleetCustomerTab,
  type ParsedFleetCustomers,
} from './utils/fleetEngine';
import {
  extractModelGroupMappings,
  parseRevenueReportTab,
  type GoodwillModelGroupEntry,
  type ParsedRevenueReport,
} from './utils/goodwillEngine';
import {
  buildServicingDataset,
  type ServicingModelKit,
} from './utils/servicingEngine';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { SignedOutScreen } from './components/SignedOutScreen';
import { DeclarationTable } from './components/DeclarationTable';
import { BreakdownCharts } from './components/BreakdownCharts';
import { IssueRecordsView } from './components/IssueRecordsView';
import { JobCardsView } from './components/JobCardsView';
import { ItemCatalogView } from './components/ItemCatalogView';
import { SheetSetupPanel } from './components/SheetSetupPanel';
import { InventoryDashboard } from './components/InventoryDashboard';
import { VehicleInfoDashboard } from './components/VehicleInfoDashboard';
import { ServicingDashboard } from './components/ServicingDashboard';
import { SalesGoodwillView } from './components/SalesGoodwillView';

type ActiveTab =
  | 'dashboard'
  | 'salesgoodwill'
  | 'inventory'
  | 'vehicles'
  | 'servicing'
  | 'records'
  | 'jobcards'
  | 'catalog'
  | 'setup';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'dashboard', label: 'Scrap Count' },
  { id: 'salesgoodwill', label: 'Sales GoodWill' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'vehicles', label: 'Vehicle Info' },
  { id: 'servicing', label: 'Servicing' },
  { id: 'records', label: 'Records' },
  { id: 'jobcards', label: 'Job Cards' },
  { id: 'catalog', label: 'Item Codes' },
  { id: 'setup', label: 'Sheet Setup' },
];

export default function App() {
  // Initial settings (prefer ?api= share link, then localStorage, then VITE_APPS_SCRIPT_URL)
  const [settings, setSettings] = useState<AppSettings>(() => {
    const base = loadSettings();
    const queryUrl = getQueryAppsScriptUrl();
    const envUrl = getEnvAppsScriptUrl();
    const resolvedUrl = queryUrl || base.appsScriptUrl || envUrl;
    return {
      ...base,
      appsScriptUrl: resolvedUrl,
    };
  });

  const [inventorySettings, setInventorySettings] = useState<InventorySettings>(() =>
    loadInventorySettings()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  // Direct Google Sheets (Apps Script) payload & loading state
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [rawPayload, setRawPayload] = useState<DirectSheetPayload | null>(null);

  // Parsed datasets
  const [metadata, setMetadata] = useState<SheetMetadata | null>(null);
  const [parsedIssues, setParsedIssues] = useState<ParsedIssueReport | null>(null);
  const [parsedItems, setParsedItems] = useState<ParsedItemList | null>(null);
  const [parsedOpenJobCards, setParsedOpenJobCards] = useState<ParsedOpenJobCards | null>(null);
  const [parsedAceMapping, setParsedAceMapping] = useState<ParsedAceMapping | null>(null);
  const [parsedCurrentStock, setParsedCurrentStock] = useState<ParsedCurrentStock | null>(null);
  const [parsedFleet, setParsedFleet] = useState<ParsedFleetCustomers | null>(null);
  const [parsedRevenue, setParsedRevenue] = useState<ParsedRevenueReport | null>(null);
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

  const parsePayloadIntoState = useCallback(
    (payload: DirectSheetPayload, preferred?: Partial<AppSettings>) => {
      const sheetNames = payload.metadata.sheetNames;
      const detected = detectDefaultTabs(sheetNames);

      const issueTab =
        preferred?.issueReportTab && sheetNames.includes(preferred.issueReportTab)
          ? preferred.issueReportTab
          : detected.issueReportTab;

      const itemTab =
        preferred?.itemListTab && sheetNames.includes(preferred.itemListTab)
          ? preferred.itemListTab
          : detected.itemListTab;

      const openJobCardTab =
        preferred?.openJobCardTab === ''
          ? ''
          : preferred?.openJobCardTab && sheetNames.includes(preferred.openJobCardTab)
          ? preferred.openJobCardTab
          : detected.openJobCardTab;

      const aceMappingTab =
        preferred?.aceMappingTab === ''
          ? ''
          : preferred?.aceMappingTab && sheetNames.includes(preferred.aceMappingTab)
          ? preferred.aceMappingTab
          : detected.aceMappingTab;

      const currentStockTab =
        preferred?.currentStockTab === ''
          ? ''
          : preferred?.currentStockTab && sheetNames.includes(preferred.currentStockTab)
          ? preferred.currentStockTab
          : detected.currentStockTab;

      const fleetCustomerTab =
        preferred?.fleetCustomerTab === ''
          ? ''
          : preferred?.fleetCustomerTab && sheetNames.includes(preferred.fleetCustomerTab)
          ? preferred.fleetCustomerTab
          : detected.fleetCustomerTab;

      const revenueReportTab =
        preferred?.revenueReportTab === ''
          ? ''
          : preferred?.revenueReportTab && sheetNames.includes(preferred.revenueReportTab)
          ? preferred.revenueReportTab
          : detected.revenueReportTab;

      const issueRows = issueTab ? payload.tabs[issueTab] ?? [] : [];
      const itemRows = itemTab ? payload.tabs[itemTab] ?? [] : [];
      const openJobCardRows = openJobCardTab ? payload.tabs[openJobCardTab] ?? null : null;
      const aceMappingRows = aceMappingTab ? payload.tabs[aceMappingTab] ?? null : null;
      const currentStockRows = currentStockTab ? payload.tabs[currentStockTab] ?? null : null;
      const fleetRows = fleetCustomerTab ? payload.tabs[fleetCustomerTab] ?? null : null;
      const revenueRows = revenueReportTab ? payload.tabs[revenueReportTab] ?? null : null;

      const nextParsedIssues = issueTab ? parseIssueReportTab(issueRows, issueTab) : null;
      const nextParsedItems = itemTab ? parseItemListTab(itemRows, itemTab) : null;
      const nextParsedOpenJobCards =
        openJobCardRows && openJobCardTab
          ? parseOpenJobCardTab(openJobCardRows, openJobCardTab)
          : null;
      const nextParsedAceMapping =
        aceMappingRows && aceMappingTab
          ? parseAceMappingTab(aceMappingRows, aceMappingTab)
          : null;
      const nextParsedCurrentStock =
        currentStockRows && currentStockTab
          ? parseCurrentStockTab(currentStockRows, currentStockTab)
          : null;
      const nextParsedFleet =
        fleetRows && fleetCustomerTab
          ? parseFleetCustomerTab(fleetRows, fleetCustomerTab)
          : null;
      const nextParsedRevenue =
        revenueRows && revenueReportTab
          ? parseRevenueReportTab(revenueRows, revenueReportTab)
          : null;

      setMetadata(payload.metadata);
      setParsedIssues(nextParsedIssues);
      setParsedItems(nextParsedItems);
      setParsedOpenJobCards(nextParsedOpenJobCards);
      setParsedAceMapping(nextParsedAceMapping);
      setParsedCurrentStock(nextParsedCurrentStock);
      setParsedFleet(nextParsedFleet);
      setParsedRevenue(nextParsedRevenue);
      setModelGroups(extractModelGroupMappings(nextParsedAceMapping));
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
      }));
    },
    []
  );

  const loadFromAppsScript = useCallback(
    async (
      apiUrl: string,
      preferredTabs?: Partial<AppSettings>,
      options?: { showSuccessNotice?: boolean }
    ): Promise<boolean> => {
      if (!apiUrl) return false;
      setIsLoadingSheet(true);
      setSheetError(null);
      setSyncNotice(null);

      try {
        const payload = await fetchAllFromAppsScript(apiUrl);
        setRawPayload(payload);
        parsePayloadIntoState(payload, preferredTabs);
        void saveCachedSheetPayload(payload);
        if (options?.showSuccessNotice) {
          setSyncNotice({
            type: 'ok',
            text: `Live data loaded from Google Sheets (${payload.metadata.sheetNames.length} tabs).`,
          });
        }
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not load data from the Google Apps Script Web App URL.';
        setSheetError(message);
        return false;
      } finally {
        setIsLoadingSheet(false);
      }
    },
    [parsePayloadIntoState]
  );

  // Boot: restore instant IndexedDB cache if matching URL, then auto-fetch live from Apps Script
  useEffect(() => {
    let active = true;
    const boot = async () => {
      const targetUrl = settings.appsScriptUrl;
      const cached = await loadCachedSheetPayload();
      if (!active) return;

      if (cached && (!targetUrl || cached.apiUrl === targetUrl)) {
        setRawPayload(cached);
        parsePayloadIntoState(cached, settings);
        setIsInitializing(false);
        if (targetUrl) {
          void loadFromAppsScript(targetUrl, settings);
        }
        return;
      }

      if (targetUrl) {
        await loadFromAppsScript(targetUrl, settings);
      }
      if (active) setIsInitializing(false);
    };
    void boot();
    return () => {
      active = false;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnectApiUrl = async (apiUrl: string) => {
    setSettings((prev) => ({ ...prev, appsScriptUrl: apiUrl }));
    const ok = await loadFromAppsScript(apiUrl, undefined, { showSuccessNotice: true });
    if (ok) {
      setActiveTab('dashboard');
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
      parsePayloadIntoState(rawPayload, nextSettings);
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
    setModelGroups([]);
    setLastSyncedAt(null);
    setSheetError(null);
    setSyncNotice(null);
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
    }));
    setActiveTab('setup');
  };

  const handleCopyShareLink = async () => {
    const shareUrl = buildShareableAppUrl(settings.appsScriptUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setSyncNotice({
        type: 'err',
        text: `Copy this share link manually: ${shareUrl}`,
      });
    }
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

  const vehicleReport = useMemo(() => {
    if (!parsedOpenJobCards) return null;
    return computeVehicleReport(parsedOpenJobCards, parsedIssues, parsedCurrentStock);
  }, [parsedOpenJobCards, parsedIssues, parsedCurrentStock]);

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

  const applyPresetRange = (preset: 'default' | 'thisMonth' | 'last30' | 'allSheet') => {
    const today = new Date();
    if (preset === 'default') {
      setSettings((prev) => ({ ...prev, startDate: '2026-09-16', endDate: '2026-11-19' }));
      return;
    }
    if (preset === 'thisMonth') {
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      setSettings((prev) => ({
        ...prev,
        startDate: toIsoDate(first),
        endDate: toIsoDate(last),
      }));
      return;
    }
    if (preset === 'last30') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      setSettings((prev) => ({
        ...prev,
        startDate: toIsoDate(start),
        endDate: toIsoDate(today),
      }));
      return;
    }
    if (preset === 'allSheet' && report?.dateBounds.minIso && report?.dateBounds.maxIso) {
      setSettings((prev) => ({
        ...prev,
        startDate: report.dateBounds.minIso!,
        endDate: report.dateBounds.maxIso!,
      }));
    }
  };

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-[#f6f8fa] flex items-center justify-center">
        <div className="inline-flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#1e40af]" aria-hidden="true" />
          Loading workshop data from Google Sheets...
        </div>
      </div>
    );
  }

  const hasAnyData = Boolean(
    parsedIssues || parsedItems || parsedCurrentStock || parsedOpenJobCards || parsedRevenue
  );

  // Onboarding screen when no Apps Script URL is connected yet
  if (!settings.appsScriptUrl && !hasAnyData) {
    return (
      <SignedOutScreen
        initialUrl={settings.appsScriptUrl}
        onConnect={handleConnectApiUrl}
        isLoading={isLoadingSheet}
        error={sheetError}
      />
    );
  }

  const hasSheetData = Boolean(report && parsedItems && parsedIssues);

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      {/* Top Bar — clean 3-zone contract */}
      <header className="no-print sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 lg:gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('dashboard');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          PTS-A Panchagrah2
        </a>

        <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium overflow-x-auto">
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

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isLoadingSheet}
          title="Refresh live data from Google Sheet"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isLoadingSheet ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {isLoadingSheet ? 'Refreshing...' : 'Refresh Data'}
        </button>
      </header>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden bg-white border-b border-slate-200 overflow-x-auto"
      >
        <div className="flex items-center px-3 gap-1 min-w-max">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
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
        className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5"
      >
        {/* Google Sheets Direct Source Bar */}
        {hasAnyData && activeTab !== 'setup' && (
          <section className="no-print bg-white border border-slate-200 rounded-xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-600 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <Globe className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
                  Google Sheets Direct
                </span>
                <span aria-hidden="true">·</span>
                <span>Read-only live data via Apps Script</span>
              </div>
              <div className="text-slate-500 font-mono tabular-nums">
                {lastSyncedAt
                  ? `Last synced: ${lastSyncedAt.toLocaleDateString()} ${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Waiting for first sync'}
                {metadata?.title ? ` · ${metadata.title}` : ''}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {settings.appsScriptUrl && (
                <button
                  type="button"
                  onClick={() => void handleCopyShareLink()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      Link Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Share Link
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={isLoadingSheet}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoadingSheet ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {isLoadingSheet ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </section>
        )}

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
        {activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'inventory' &&
          activeTab !== 'vehicles' && (
            <section className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Calendar className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
                    <span className="font-medium text-slate-700">Report Duration</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDisplayDate(settings.startDate)} to {formatDisplayDate(settings.endDate)}
                    </span>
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
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, endDate: e.target.value }))
                        }
                        className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] w-full sm:w-auto"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPresetRange('default')}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    16/09–19/11/26
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('thisMonth')}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    This Month
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetRange('last30')}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Last 30 Days
                  </button>
                  {report?.dateBounds.minIso && report?.dateBounds.maxIso && (
                    <button
                      type="button"
                      onClick={() => applyPresetRange('allSheet')}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      All Sheet Dates
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                {settings.spreadsheetTitle && (
                  <>
                    <span>
                      Source:{' '}
                      <strong className="font-medium text-slate-700">
                        {settings.spreadsheetTitle}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>
                  Tabs:{' '}
                  {[
                    settings.issueReportTab || 'Issue Report',
                    settings.itemListTab || 'Item List',
                    settings.openJobCardTab || null,
                    settings.aceMappingTab || null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {lastSyncedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Synced{' '}
                      {lastSyncedAt.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </>
                )}
              </div>
            </section>
          )}

        {/* Inline Error Banner */}
        {sheetError && activeTab !== 'setup' && (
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
          />
        )}

        {/* Vehicle Info View */}
        {activeTab === 'vehicles' && (
          <VehicleInfoDashboard
            report={vehicleReport}
            fleetReport={buildFleetReport(parsedFleet, vehicleReport)}
            isLoadingFleet={isLoadingSheet}
            fleetUpdatedAt={parsedFleet ? lastSyncedAt : null}
            isSignedIn={true}
            isAdmin={true}
            isLoading={isLoadingSheet}
            onSignIn={() => setActiveTab('setup')}
            onOpenSetup={() => setActiveTab('setup')}
            lastUpdatedAt={lastSyncedAt}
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
        {activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'inventory' &&
          activeTab !== 'vehicles' &&
          activeTab !== 'servicing' &&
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
        {activeTab !== 'setup' &&
          activeTab !== 'salesgoodwill' &&
          activeTab !== 'vehicles' &&
          activeTab !== 'servicing' &&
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
              onPrint={() => window.print()}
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

        {/* Issue Records View */}
        {activeTab === 'records' && report && (
          <IssueRecordsView
            records={report.matchedIssues}
            itemFilter={recordItemFilter}
            bucketFilter={recordBucketFilter}
            aceFilter={recordAceFilter}
            onChangeItemFilter={setRecordItemFilter}
            onChangeBucketFilter={setRecordBucketFilter}
            onChangeAceFilter={setRecordAceFilter}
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
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Direct Read-Only Google Sheets Mode</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer self-start sm:self-auto"
          >
            Sheet Setup
          </button>
        </div>
      </footer>

      <FloatingChatWidget />
    </div>
  );
}
