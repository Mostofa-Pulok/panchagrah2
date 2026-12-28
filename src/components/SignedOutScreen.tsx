import { useState } from 'react';
import { Check, Copy, FileSpreadsheet, Loader2 } from 'lucide-react';
import { APPS_SCRIPT_CODE_TEMPLATE, validateAppsScriptUrl } from '../services/appsScript';

interface ConnectSheetScreenProps {
  initialUrl?: string;
  onConnect: (appsScriptUrl: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
}

export function SignedOutScreen({
  initialUrl = '',
  onConnect,
  isLoading,
  error,
}: ConnectSheetScreenProps) {
  const [apiUrl, setApiUrl] = useState(initialUrl);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const valid = validateAppsScriptUrl(apiUrl);
    if (!valid) {
      setLocalError(
        'Please paste a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).'
      );
      return;
    }
    await onConnect(valid);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE_TEMPLATE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setShowGuide(true);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-4 sm:px-8 h-14 flex items-center justify-between gap-3">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          PTS-A Panchagrah2
        </span>
        <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
          Google Sheets Direct
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-3">
              <FileSpreadsheet className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
              <span>Google Apps Script Web App API</span>
              <span aria-hidden="true">·</span>
              <span>Read-Only Direct Access</span>
            </div>

            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight mb-2"
              style={{ textWrap: 'balance' }}
            >
              Monthly Scrap Disposal &amp; Workshop Dashboard
            </h1>

            <p className="text-sm text-slate-600 leading-relaxed">
              Connect directly to your Google Sheet using a read-only Google Apps Script Web App
              URL. No Firestore database or Google sign-in is required — all reports calculate live
              in your browser.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <label
              htmlFor="connect-api-url"
              className="block text-xs font-semibold text-slate-800"
            >
              Google Apps Script Web App URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="connect-api-url"
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="flex-1 h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                required
              />
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Loading...
                  </>
                ) : (
                  'Connect Sheet'
                )}
              </button>
            </div>
            {(localError || error) && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-800"
              >
                {localError || error}
              </div>
            )}
          </form>

          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                First time? Quick 3-step setup
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      Code Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Apps Script
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGuide((prev) => !prev)}
                  className="px-3 py-1.5 text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
                >
                  {showGuide ? 'Hide code' : 'View code'}
                </button>
              </div>
            </div>

            <ol className="text-xs sm:text-sm text-slate-600 space-y-1.5 list-decimal list-inside">
              <li>
                Open your Google Sheet, go to{' '}
                <strong className="font-medium text-slate-800">Extensions → Apps Script</strong>,
                and paste the copied code into <code className="font-mono text-xs">Code.gs</code>.
              </li>
              <li>
                Click{' '}
                <strong className="font-medium text-slate-800">
                  Deploy → New deployment → Web app
                </strong>{' '}
                with <strong className="font-medium text-slate-800">Execute as: Me</strong> and{' '}
                <strong className="font-medium text-slate-800">Who has access: Anyone</strong>.
              </li>
              <li>
                Copy the deployed <code className="font-mono text-xs">.../exec</code> URL and paste
                it above.
              </li>
            </ol>

            {showGuide && (
              <pre className="mt-3 p-3.5 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-64 leading-relaxed">
                <code>{APPS_SCRIPT_CODE_TEMPLATE}</code>
              </pre>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
