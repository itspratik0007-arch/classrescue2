import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Save } from 'lucide-react';
import {
  FIELD_LIMITS,
  type DisruptionRun,
  type NoticeTone,
} from '../../shared/types.ts';
import { draftNoticeApi } from '../services/apiClient.ts';

interface NoticesViewProps {
  activeRun: DisruptionRun | null;
  onSaveNotice: (runId: string, notice: string, tone: NoticeTone) => Promise<void>;
}

export function NoticesView({ activeRun, onSaveNotice }: NoticesViewProps) {
  const [draft, setDraft] = useState('');
  const [tone, setTone] = useState<NoticeTone>('concise');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (activeRun) {
      setDraft(activeRun.studentNotice || '');
      setTone(activeRun.noticeTone || 'concise');
    } else {
      setDraft('');
    }
    setFeedback(null);
  }, [activeRun?.id, activeRun?.studentNotice, activeRun?.noticeTone]);

  if (!activeRun) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-10 text-center space-y-2">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          No student notice drafted yet
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Report a disruption on the Operations desk to generate a concise WhatsApp-ready class notice.
        </p>
      </div>
    );
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback('Could not access clipboard. Please select and copy manually.');
    }
  }

  async function handleSave() {
    if (!activeRun) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveNotice(activeRun.id, draft, tone);
      setFeedback('Notice saved to Firestore.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save notice.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerate(nextTone: NoticeTone) {
    if (!activeRun) return;
    setTone(nextTone);
    setRegenerating(true);
    setFeedback(null);
    try {
      const res = await draftNoticeApi({
        message: activeRun.message,
        tone: nextTone,
        changes: activeRun.changes,
        rejectedOptions: activeRun.rejectedOptions,
        unresolvableClasses: activeRun.unresolvableClasses,
      });
      setDraft(res.studentNotice);
      await onSaveNotice(activeRun.id, res.studentNotice, nextTone);
      setFeedback(`Updated notice in ${nextTone} style.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not regenerate notice.');
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              WhatsApp student notice editor
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Grounded strictly in verified changes · Ready to paste into class groups
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] rounded-lg">
            <button
              type="button"
              disabled={regenerating}
              onClick={() => void handleRegenerate('concise')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tone === 'concise'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Concise
            </button>
            <button
              type="button"
              disabled={regenerating}
              onClick={() => void handleRegenerate('formal')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tone === 'formal'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Formal
            </button>
          </div>
        </div>

        <textarea
          rows={6}
          maxLength={FIELD_LIMITS.NOTICE_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] focus:border-blue-500 rounded-lg px-4 py-3 text-sm text-slate-900 dark:text-slate-100 leading-relaxed outline-none resize-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {draft.length}/{FIELD_LIMITS.NOTICE_MAX} chars
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={regenerating}
              onClick={() => void handleRegenerate(tone)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
              <span>{regenerating ? 'Drafting...' : 'Regenerate'}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy for WhatsApp'}</span>
            </button>
          </div>
        </div>

        {feedback && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300">{feedback}</p>
        )}
      </section>

      <aside className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Class group preview
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            How students will read this update
          </p>
        </div>

        <div className="bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 space-y-2">
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Department Notice
          </p>
          <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
            {draft || 'Notice text will appear here.'}
          </p>
          <p className="text-[11px] text-slate-500 text-right font-mono tabular-nums pt-1">
            {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
      </aside>
    </div>
  );
}
