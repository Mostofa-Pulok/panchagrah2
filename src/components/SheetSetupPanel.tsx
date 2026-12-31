import { useState, useEffect } from 'react';
import { Check, Code2, Copy, Loader2, RefreshCw, Unlink } from 'lucide-react';
import type {
  AppSettings,
  ComputedReport,
  HeaderMatchStatus,
  SheetMetadata,
} from '../types';
import {
  APPS_SCRIPT_CODE_TEMPLATE,
  buildShareableAppUrl,
  validateAppsScriptUrl,
} from '../services/appsScript';
import { ENGINE_OIL_PACK_SIZE_MAP } from '../utils/reportEngine';

interface SheetSetupPanelProps {
  settings: AppSettings;
  metadata: SheetMetadata | null;
  issueHeaderStatus: HeaderMatchStatus | null;
  itemHeaderStatus: HeaderMatchStatus | null;
  openJobCardHeaderStatus: HeaderMatchStatus | null;
  aceMappingHeaderStatus: HeaderMatchStatus | null;
  currentStockHeaderStatus: HeaderMatchStatus | null;
  revenueHeaderStatus?: HeaderMatchStatus | null;
  grvHeaderStatus?: HeaderMatchStatus | null;
  alternativeCodeHeaderStatus?: HeaderMatchStatus | null;
  tongiStockHeaderStatus?: HeaderMatchStatus | null;
  tongiOpenJobCardHeaderStatus?: HeaderMatchStatus | null;
  tongiIssueReportHeaderStatus?: HeaderMatchStatus | null;
  currentStockMeta?: { stockUpdatedAt: string; warehouseUpdatedAt: string } | null;
  lookupDiagnostics: ComputedReport['lookupDiagnostics'] | null;
  isLoading: boolean;
  error: string | null;
  onConnectApiUrl: (appsScriptUrl: string) => Promise<void>;
  onUpdateTabsAndSync: (updates: Partial<AppSettings>) => Promise<void>;
  onDisconnectSheet: () => void;
  onUpdateWorkshopSettings: (updates: Partial<AppSettings>) => void;
}

export function SheetSetupPanel({
  settings,
  metadata,
  issueHeaderStatus,
  itemHeaderStatus,
  openJobCardHeaderStatus,
  aceMappingHeaderStatus,
  currentStockHeaderStatus,
  revenueHeaderStatus,
  grvHeaderStatus,
  alternativeCodeHeaderStatus,
  tongiStockHeaderStatus,
  tongiOpenJobCardHeaderStatus,
  tongiIssueReportHeaderStatus,
  currentStockMeta,
  lookupDiagnostics,
  isLoading,
  error,
  onConnectApiUrl,
  onUpdateTabsAndSync,
  onDisconnectSheet,
  onUpdateWorkshopSettings,
}: SheetSetupPanelProps) {
  const [apiUrlInput, setApiUrlInput] = useState(settings.appsScriptUrl);
  const [workshopName, setWorkshopName] = useState(settings.workshopName);
  const [issueTab, setIssueTab] = useState(settings.issueReportTab);
  const [itemTab, setItemTab] = useState(settings.itemListTab);
  const [openJobCardTab, setOpenJobCardTab] = useState(settings.openJobCardTab);
  const [aceMappingTab, setAceMappingTab] = useState(settings.aceMappingTab);
  const [currentStockTab, setCurrentStockTab] = useState(settings.currentStockTab);
  const [fleetCustomerTab, setFleetCustomerTab] = useState(settings.fleetCustomerTab ?? '');
  const [revenueReportTab, setRevenueReportTab] = useState(settings.revenueReportTab ?? '');
  const [grvReceiptTab, setGrvReceiptTab] = useState(settings.grvReceiptTab ?? '');
  const [alternativeCodeTab, setAlternativeCodeTab] = useState(settings.alternativeCodeTab ?? '');
  const [tongiStockTab, setTongiStockTab] = useState(settings.tongiStockTab ?? '');
  const [tongiOpenJobCardTab, setTongiOpenJobCardTab] = useState(
    settings.tongiOpenJobCardTab ?? ''
  );
  const [tongiIssueReportTab, setTongiIssueReportTab] = useState(
    settings.tongiIssueReportTab ?? ''
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);

  useEffect(() => {
    setApiUrlInput(settings.appsScriptUrl);
    setWorkshopName(settings.workshopName);
    setIssueTab(settings.issueReportTab);
    setItemTab(settings.itemListTab);
    setOpenJobCardTab(settings.openJobCardTab);
    setAceMappingTab(settings.aceMappingTab);
    setCurrentStockTab(settings.currentStockTab);
    setFleetCustomerTab(settings.fleetCustomerTab ?? '');
    setRevenueReportTab(settings.revenueReportTab ?? '');
    setGrvReceiptTab(settings.grvReceiptTab ?? '');
    setAlternativeCodeTab(settings.alternativeCodeTab ?? '');
    setTongiStockTab(settings.tongiStockTab ?? '');
    setTongiOpenJobCardTab(settings.tongiOpenJobCardTab ?? '');
    setTongiIssueReportTab(settings.tongiIssueReportTab ?? '');
  }, [settings]);

  const handleLoadSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const valid = validateAppsScriptUrl(apiUrlInput);
    if (!valid) {
      setLocalError(
        'Please enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).'
      );
      return;
    }
    await onConnectApiUrl(valid);
  };

  const handleApplyTabs = async () => {
    setLocalError(null);
    await onUpdateTabsAndSync({
      issueReportTab: issueTab,
      itemListTab: itemTab,
      openJobCardTab,
      aceMappingTab,
      currentStockTab,
      fleetCustomerTab,
      revenueReportTab,
      grvReceiptTab,
      alternativeCodeTab,
      tongiStockTab,
      tongiOpenJobCardTab,
      tongiIssueReportTab,
      workshopName: workshopName.trim() || 'PTS Panchagrah',
    });
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE_TEMPLATE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setShowScriptCode(true);
    }
  };

  const handleCopyShareLink = async () => {
    const shareUrl = buildShareableAppUrl(settings.appsScriptUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setLocalError(`Copy this share link manually: ${shareUrl}`);
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Google Sheets Direct Connection (Apps Script Web App)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connects directly to your Google Sheet via a read-only Apps Script Web App URL — no
              Firestore database or sign-in required.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 self-start">
            {settings.appsScriptUrl && (
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1e40af] hover:text-[#1e3a8a] cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    Share Link Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy Share Link
                  </>
                )}
              </button>
            )}
            {settings.appsScriptUrl && (
              <button
                type="button"
                onClick={onDisconnectSheet}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                Unlink Sheet
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleLoadSheet} className="space-y-3">
          <div>
            <label
              htmlFor="apps-script-url-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Google Apps Script Web App URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="apps-script-url-input"
                type="url"
                value={apiUrlInput}
                onChange={(e) => setApiUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="flex-1 h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] font-mono"
              />
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 h-10 px-5 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Loading...
                  </>
                ) : (
                  'Load Sheet'
                )}
              </button>
            </div>
          </div>
        </form>

        {(localError || error) && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-800"
          >
            {localError || error}
          </div>
        )}

        {metadata && (
          <div className="mt-6 pt-5 border-t border-slate-200 space-y-4">
            <div className="text-xs text-slate-600">
              Connected workbook:{' '}
              <strong className="text-slate-900 font-semibold">{metadata.title}</strong>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono">{metadata.sheetNames.length} tabs detected</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="issue-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Issue Report Tab
                </label>
                <select
                  id="issue-tab-select"
                  value={issueTab}
                  onChange={(e) => setIssueTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="item-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Item List Tab
                </label>
                <select
                  id="item-tab-select"
                  value={itemTab}
                  onChange={(e) => setItemTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="open-jobcard-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  All Open JobCard Tab (Model Lookup)
                </label>
                <select
                  id="open-jobcard-tab-select"
                  value={openJobCardTab}
                  onChange={(e) => setOpenJobCardTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (use Issue Report columns)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ace-mapping-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  ACE or Non ACE Tab (Model Mapping)
                </label>
                <select
                  id="ace-mapping-tab-select"
                  value={aceMappingTab}
                  onChange={(e) => setAceMappingTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (use Issue Report columns)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="current-stock-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Current Stock Tab (Inventory Dashboard)
                </label>
                <select
                  id="current-stock-tab-select"
                  value={currentStockTab}
                  onChange={(e) => setCurrentStockTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (Scrap Count only)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="fleet-customer-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Fleet Customer Tab (Vehicle Info)
                </label>
                <select
                  id="fleet-customer-tab-select"
                  value={fleetCustomerTab}
                  onChange={(e) => setFleetCustomerTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="revenue-report-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Revenue Report Tab (Sales GoodWill)
                </label>
                <select
                  id="revenue-report-tab-select"
                  value={revenueReportTab}
                  onChange={(e) => setRevenueReportTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="grv-receipt-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  GRV Receipt Tab (GRV)
                  {grvHeaderStatus && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                      · {grvHeaderStatus.rowCount} rows
                    </span>
                  )}
                </label>
                <select
                  id="grv-receipt-tab-select"
                  value={grvReceiptTab}
                  onChange={(e) => setGrvReceiptTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="alternative-code-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Alternative Code Tab (Estimate Prices)
                  {alternativeCodeHeaderStatus && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                      · {alternativeCodeHeaderStatus.rowCount} rows
                    </span>
                  )}
                </label>
                <select
                  id="alternative-code-tab-select"
                  value={alternativeCodeTab}
                  onChange={(e) => setAlternativeCodeTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (fallback to Branch Stock)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tongi-stock-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Tongi_Stock Tab (Estimate Tongi)
                  {tongiStockHeaderStatus && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                      · {tongiStockHeaderStatus.rowCount} F/L rows
                    </span>
                  )}
                </label>
                <select
                  id="tongi-stock-tab-select"
                  value={tongiStockTab}
                  onChange={(e) => setTongiStockTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional · for PTS-A Tongi)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tongi-open-jobcard-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  All Open JobCard (Tongi) Tab
                  {tongiOpenJobCardHeaderStatus && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                      · {tongiOpenJobCardHeaderStatus.rowCount} rows
                    </span>
                  )}
                </label>
                <select
                  id="tongi-open-jobcard-tab-select"
                  value={tongiOpenJobCardTab}
                  onChange={(e) => setTongiOpenJobCardTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional · for PTS-A Tongi)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tongi-issue-report-tab-select"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Issue Report (Tongi) Tab
                  {tongiIssueReportHeaderStatus && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                      · {tongiIssueReportHeaderStatus.rowCount} rows
                    </span>
                  )}
                </label>
                <select
                  id="tongi-issue-report-tab-select"
                  value={tongiIssueReportTab}
                  onChange={(e) => setTongiIssueReportTab(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="">None (optional · for Tongi_Stock)</option>
                  {metadata.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="workshop-name-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Workshop Name (Report Header)
                </label>
                <input
                  id="workshop-name-input"
                  type="text"
                  value={workshopName}
                  onChange={(e) => {
                    setWorkshopName(e.target.value);
                    onUpdateWorkshopSettings({ workshopName: e.target.value });
                  }}
                  placeholder="PTS Panchagrah"
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-700">Engine Oil Qty Calculation</span>
                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg self-start">
                  <button
                    type="button"
                    onClick={() => onUpdateWorkshopSettings({ multiplyOilByPackSize: true })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      settings.multiplyOilByPackSize
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Qty × Pack Size (Ltr)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateWorkshopSettings({ multiplyOilByPackSize: false })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      !settings.multiplyOilByPackSize
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Direct Qty (Already Ltr)
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleApplyTabs}
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs sm:text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer self-start sm:self-end"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Apply Tabs &amp; Refresh
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Apps Script Deploy Guide */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
              Google Apps Script (Read-Only Web App Code)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste this script once into your Google Sheet to serve read-only JSON directly to this
              dashboard.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Code Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy Code.gs
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowScriptCode((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {showScriptCode ? 'Hide Code' : 'View Code'}
            </button>
          </div>
        </div>

        <ol className="text-xs text-slate-600 space-y-1 list-decimal list-inside">
          <li>
            Open your Google Sheet → <strong className="font-medium text-slate-800">Extensions → Apps Script</strong>.
          </li>
          <li>
            Replace the contents of <code className="font-mono">Code.gs</code> with the script above.
          </li>
          <li>
            Click <strong className="font-medium text-slate-800">Deploy → New deployment → Select type: Web app</strong>.
          </li>
          <li>
            Set <strong className="font-medium text-slate-800">Execute as: Me</strong> and{' '}
            <strong className="font-medium text-slate-800">Who has access: Anyone</strong>, then deploy.
          </li>
          <li>
            Paste the resulting <code className="font-mono">.../exec</code> URL in the box above and click{' '}
            <strong className="font-medium text-slate-800">Load Sheet</strong>.
          </li>
        </ol>

        {showScriptCode && (
          <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-72 leading-relaxed">
            <code>{APPS_SCRIPT_CODE_TEMPLATE}</code>
          </pre>
        )}
      </section>

      {/* Column Verification Audit */}
      {(issueHeaderStatus ||
        itemHeaderStatus ||
        openJobCardHeaderStatus ||
        aceMappingHeaderStatus ||
        currentStockHeaderStatus ||
        revenueHeaderStatus) && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Detected Sheet Columns</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              This lists the header names read directly from each tab of your Google Sheet so you
              can confirm everything loaded properly.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            {[
              { label: 'Issue Report', status: issueHeaderStatus },
              { label: 'Item List', status: itemHeaderStatus },
              { label: 'All Open JobCard', status: openJobCardHeaderStatus },
              { label: 'ACE or Non ACE', status: aceMappingHeaderStatus },
              { label: 'Current Stock', status: currentStockHeaderStatus },
              { label: 'Revenue Report', status: revenueHeaderStatus },
              { label: 'Alternative Code', status: alternativeCodeHeaderStatus },
              { label: 'Tongi_Stock (Estimate F/L)', status: tongiStockHeaderStatus },
              { label: 'All Open JobCard (Tongi)', status: tongiOpenJobCardHeaderStatus },
              { label: 'Issue Report (Tongi)', status: tongiIssueReportHeaderStatus },
            ].map(({ label, status }) =>
              status ? (
                <div key={label} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {label} ({status.tabName})
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {status.rowCount} rows
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    {status.headers.length > 0 ? status.headers.join(' · ') : 'No headers found'}
                  </p>
                  {label === 'Current Stock' &&
                    (currentStockMeta?.stockUpdatedAt || currentStockMeta?.warehouseUpdatedAt) && (
                      <p className="text-slate-500 font-mono tabular-nums">
                        D1 (Stock): {currentStockMeta.stockUpdatedAt || '-'} · Q1 (Warehouse):{' '}
                        {currentStockMeta.warehouseUpdatedAt || '-'}
                      </p>
                    )}
                  {status.missingColumns.length > 0 && (
                    <p className="text-red-700 font-medium">
                      Missing expected columns: {status.missingColumns.join(', ')}
                    </p>
                  )}
                </div>
              ) : null
            )}
          </div>
        </section>
      )}

      {/* Relational Model & ACE Lookup Audit */}
      {lookupDiagnostics && lookupDiagnostics.oilRowsTotal > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Engine Oil Model &amp; ACE Lookup Audit
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Chain: Issue Report (Job Card No) → All Open JobCard (Model) → ACE or Non ACE
              (Category) for the currently selected date range.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pb-4 border-b border-slate-100">
            <div>
              <div className="text-slate-500">Engine Oil Rows</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {lookupDiagnostics.oilRowsTotal}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Model Resolved via Job Card</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {lookupDiagnostics.jobCardsMatchedModel} / {lookupDiagnostics.oilRowsTotal}
              </div>
            </div>
            <div>
              <div className="text-slate-500">ACE / Non ACE Matched</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {lookupDiagnostics.modelsMatchedAce} / {lookupDiagnostics.oilRowsTotal}
              </div>
            </div>
          </div>

          {lookupDiagnostics.unmatchedJobCards.length === 0 &&
          lookupDiagnostics.unmatchedModels.length === 0 ? (
            <p className="pt-3 text-xs text-emerald-800 font-medium">
              All Engine Oil rows resolved cleanly to a vehicle Model and ACE / Non ACE category.
            </p>
          ) : (
            <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              {lookupDiagnostics.unmatchedJobCards.length > 0 && (
                <div>
                  <div className="font-semibold text-amber-900 mb-1.5">
                    Unmatched Job Cards (no Model found in All Open JobCard)
                  </div>
                  <div className="divide-y divide-slate-100 border-t border-slate-100 max-h-48 overflow-y-auto">
                    {lookupDiagnostics.unmatchedJobCards.slice(0, 20).map((item) => (
                      <div key={item.jobCardNo} className="flex items-center justify-between py-1.5">
                        <span className="font-mono text-slate-800">{item.jobCardNo}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {item.count} row{item.count === 1 ? '' : 's'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {lookupDiagnostics.unmatchedModels.length > 0 && (
                <div>
                  <div className="font-semibold text-amber-900 mb-1.5">
                    Unmatched Models (add to ACE or Non ACE tab)
                  </div>
                  <div className="divide-y divide-slate-100 border-t border-slate-100 max-h-48 overflow-y-auto">
                    {lookupDiagnostics.unmatchedModels.slice(0, 20).map((item) => (
                      <div key={item.model} className="flex items-center justify-between py-1.5">
                        <span className="font-mono text-slate-800">{item.model}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {item.count} row{item.count === 1 ? '' : 's'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Column Guide */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Expected Google Sheet Format</h3>
        <div className="space-y-3 text-xs text-slate-600">
          <div>
            <div className="font-semibold text-slate-900 mb-1">Tab 1: Issue Report</div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              SL · Purchase Type · Item Code · Description · Add&apos;l Description · Group · Job
              Card No · Issue Date · Issue Type · Qty · Unit Price · Amount
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="font-semibold text-slate-900 mb-1">Tab 2: Item List</div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              SL · Item Code · Discription · Item Name · Pack Size/ Qty. · Unit
            </p>
            <p className="mt-1.5 text-slate-500">
              Recognized Item Names: Engine Oil, Air Filter (Primary), Air Filter (Secondary), Fuel
              Filter, Oil Filter. Free/Warranty rows match any Issue Type containing &ldquo;Free&rdquo;
              or &ldquo;Warranty&rdquo;; all other types are grouped under Chargeable.
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="font-semibold text-slate-900 mb-1">Tab 3: All Open JobCard</div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              SL · Job Card No · Service Type · Job Date · Customer Name · Model · Veh. Reg. No ·
              KM · Engine No · Chassis No · Floor Group · Close Status · Bill Status · Labour Amt ·
              Spare Amt
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="font-semibold text-slate-900 mb-1">Tab 4: ACE or Non ACE</div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              Sl No · Model · ACE · Non ACE · ACE or Non ACE
            </p>
            <p className="mt-1.5 text-slate-500">
              Linked automatically via Job Card No → Model → ACE or Non ACE.
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="font-semibold text-slate-900 mb-1">
              Tab 5: Current Stock (Header on Row 2 · Inventory Dashboard)
            </div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              SL · Itemcode · Alternator ItemCode · Discription · MRP · Type · F/L · Qty · Location
              · O2 · Group · Model · PTS Offer Price · Regular Offer Price (OTC) · Cat · Ob · SPD
              Stock · SPD TR · KP WH
            </p>
            <p className="mt-1.5 text-slate-500">
              Row 1 cell <strong className="font-medium text-slate-700">D1</strong> = Current Stock
              update date · cell <strong className="font-medium text-slate-700">Q1</strong> =
              Warehouse stock update date. Used only by the separate Inventory tab (Scrap Count is
              untouched).
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <div className="font-semibold text-slate-900 mb-1">
              Tab 6: Revenue Report (Sales GoodWill)
            </div>
            <p className="font-mono text-[11px] leading-relaxed text-slate-700">
              Labor A–I (Col D = Job Card No, Col H = Labor Amt) · Spare Parts K–V (Col N = Job
              Card No, Col U = Spare Parts &amp; Oil Amt)
            </p>
            <p className="mt-1.5 text-slate-500">
              Filters only <strong className="font-medium text-slate-700">C_</strong> credit job
              cards, matches Customer Name / Model / Vehicle Reg. (Col G) from{' '}
              <strong className="font-medium text-slate-700">All Open JobCard</strong>, and groups
              via <strong className="font-medium text-slate-700">ACE or Non ACE</strong> Col B →
              Col F.
            </p>
          </div>
        </div>
      </section>

      {/* Engine Oil Pack Size Reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Engine Oil Item Code Conversion (Issue Qty 1 → Ltr)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Applied automatically when &ldquo;Qty × Pack Size (Ltr)&rdquo; is active. Other Engine
            Oil codes use the Pack Size column from Item List.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 divide-y sm:divide-y-0 border-t border-slate-100 pt-2">
          {Object.entries(ENGINE_OIL_PACK_SIZE_MAP).map(([code, liters]) => (
            <div
              key={code}
              className="flex items-center justify-between py-1.5 border-b border-slate-100 text-xs"
            >
              <span className="font-mono tabular-nums text-slate-800">{code}</span>
              <span className="font-mono tabular-nums font-semibold text-[#1e40af]">
                {liters} Ltr
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
