import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  Moon,
  ShieldCheck,
  SplitSquareHorizontal,
  Sun,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';

interface AuthGateProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export function AuthGate({ theme, onToggleTheme }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/popup-closed-by-user/i.test(msg)) {
        setError('Sign-in popup was closed before completing.');
      } else {
        setError(`Could not sign in: ${msg}`);
      }
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b border-slate-200 dark:border-[#1E293B]">
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 font-display whitespace-nowrap shrink-0">
          ClassRescue
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <section className="lg:col-span-7 space-y-6">
          <p className="text-xs text-blue-600 dark:text-blue-400 font-medium tracking-wide">
            Timetable Disruption Recovery Desk · JSPM RSCOE Computer Engineering
          </p>
          <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.1]">
            Fix sudden timetable clashes before students wait in empty rooms.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
            Type what went wrong in everyday language. ClassRescue detects affected lectures,
            verifies teacher, class, room, and lab constraints deterministically, stages a
            side-by-side diff for approval, and syncs every AI task checkpoint to the cloud.
          </p>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="inline-flex items-center justify-center gap-2.5 px-6 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Syncs your timetable, approvals, and task sheet across sessions.
            </span>
          </div>

          {error && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-lg text-sm text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Built for real-day disruptions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Pre-loaded with the SY-A / SY-B sample schedule and availability tables.
            </p>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
            <div className="py-3.5 flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Zero-clash deterministic verification
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Independently checks teacher, class, room, and lab-only rules instead of trusting AI alone.
                </p>
              </div>
            </div>
            <div className="py-3.5 flex items-start gap-3">
              <SplitSquareHorizontal className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Side-by-side approval diff
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Inspect previous vs proposed schedules, override manually if needed, and approve before committing.
                </p>
              </div>
            </div>
            <div className="py-3.5 flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Resumable task sheet checkpoints
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Every stage updates in Firestore so switching sessions or authorized accounts picks up cleanly.
                </p>
              </div>
            </div>
            <div className="py-3.5 flex items-start gap-3">
              <Cloud className="w-4 h-4 text-slate-500 dark:text-slate-300 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Concise student notice drafting
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Generate and copy WhatsApp-ready class announcements grounded in verified changes.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
