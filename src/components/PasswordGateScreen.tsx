import { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';

const DAILY_UNLOCK_KEY = 'nitol_daily_access_unlock_v1';
const EXPECTED_ACCESS_HASH =
  '73aa97bf5e3031ab391917c145a0f045a9993e7f83b28ee5d7e3887c41424136';

interface DailyUnlockRecord {
  dateKey: string;
  token: string;
}

export function getTodayLocalDateKey(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getMsUntilNextMidnight(date = new Date()): number {
  const nextMidnight = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + 1,
    0,
    0,
    0,
    500
  );
  return Math.max(1000, nextMidnight.getTime() - date.getTime());
}

export function isDailyAccessUnlocked(): boolean {
  try {
    const raw = localStorage.getItem(DAILY_UNLOCK_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<DailyUnlockRecord>;
    if (
      parsed &&
      parsed.dateKey === getTodayLocalDateKey() &&
      parsed.token === EXPECTED_ACCESS_HASH
    ) {
      return true;
    }
    // Expired (crossed 12:00 AM midnight) or invalid — clear immediately
    localStorage.removeItem(DAILY_UNLOCK_KEY);
    return false;
  } catch {
    return false;
  }
}

export function saveDailyAccessUnlock(): void {
  try {
    const payload: DailyUnlockRecord = {
      dateKey: getTodayLocalDateKey(),
      token: EXPECTED_ACCESS_HASH,
    };
    localStorage.setItem(DAILY_UNLOCK_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface PasswordGateScreenProps {
  onUnlocked: () => void;
}

export function PasswordGateScreen({ onUnlocked }: PasswordGateScreenProps) {
  const [input, setInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) {
      setError('Please enter your ID password.');
      return;
    }

    setError(null);
    setIsChecking(true);
    try {
      const hashed = await sha256Hex(cleaned);
      if (hashed === EXPECTED_ACCESS_HASH) {
        saveDailyAccessUnlock();
        onUnlocked();
        return;
      }
      setError('Incorrect ID password. Please try again.');
      setInput('');
    } catch {
      setError('Could not verify password in this browser. Please try again.');
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-4 sm:px-8 h-14 flex items-center justify-between gap-3">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          PTS Panchagrah
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
          Protected Access
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 shadow-xs">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1e40af]">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Enter Password to Open
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Enter your ID to access the workshop dashboard. Once unlocked, this browser stays
              signed in until 12:00 AM midnight.
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div>
              <label
                htmlFor="access-id-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                ID Password
              </label>
              <div className="relative">
                <input
                  id="access-id-password"
                  type={showPassword ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter ID"
                  className="w-full h-11 pl-3.5 pr-11 text-sm font-mono tracking-wider bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-md absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isChecking}
              className="w-full h-11 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isChecking ? 'Verifying...' : 'Unlock Dashboard'}
            </button>
          </form>

          <p className="text-[11px] text-slate-400 text-center">
            Daily access resets automatically every day at 12:00 AM.
          </p>
        </div>
      </main>
    </div>
  );
}
