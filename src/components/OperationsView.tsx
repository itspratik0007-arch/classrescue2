import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  MessageSquare,
  Send,
  SplitSquareHorizontal,
} from 'lucide-react';
import { detectClashes } from '../../shared/solver.ts';
import {
  FIELD_LIMITS,
  SAMPLE_SCENARIOS,
  type DisruptionRun,
  type RevisionRecord,
  type WorkspaceDoc,
} from '../../shared/types.ts';

interface OperationsViewProps {
  workspace: WorkspaceDoc;
  activeRun: DisruptionRun | null;
  history: RevisionRecord[];
  isSubmitting: boolean;
  submitError: string | null;
  onSubmitDisruption: (message: string, allowTimeShift: boolean) => Promise<void>;
  onSubmitClarification: (run: DisruptionRun, answer: string, allowTimeShift: boolean) => Promise<void>;
  onNavigate: (tab: 'operations' | 'diff' | 'tasks' | 'notices' | 'availability') => void;
}

export function OperationsView({
  workspace,
  activeRun,
  history,
  isSubmitting,
  submitError,
  onSubmitDisruption,
  onSubmitClarification,
  onNavigate,
}: OperationsViewProps) {
  const [message, setMessage] = useState('');
  const [clarificationText, setClarificationText] = useState('');
  const [allowTimeShift, setAllowTimeShift] = useState(true);

  const liveClashes = detectClashes(workspace.committedTimetable);
  const completedSteps = activeRun
    ? activeRun.taskCheckpoints.filter((cp) => cp.state === 'completed').length
    : 0;
  const totalSteps = activeRun ? activeRun.taskCheckpoints.length : 6;

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim() || isSubmitting) return;
    const text = message.trim();
    setMessage('');
    await onSubmitDisruption(text, allowTimeShift);
  }

  async function handleClarify(answer: string) {
    if (!activeRun || !answer.trim() || isSubmitting) return;
    const clean = answer.trim();
    setClarificationText('');
    await onSubmitClarification(activeRun, clean, allowTimeShift);
  }

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#111827] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#1E293B]">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Live Scheduled Classes</p>
          <p className="text-2xl font-semibold text-slate-900 dark:text-slate-50 font-mono tabular-nums mt-1">
            {workspace.committedTimetable.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">SY-A & SY-B · 3 periods</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Applied Recoveries</p>
          <p className="text-2xl font-semibold text-slate-900 dark:text-slate-50 font-mono tabular-nums mt-1">
            {workspace.appliedDisruptionCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {history.length} saved revision{history.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Task Progress</p>
          <p className="text-2xl font-semibold text-slate-900 dark:text-slate-50 font-mono tabular-nums mt-1">
            {activeRun ? `${completedSteps}/${totalSteps}` : 'Idle'}
          </p>
          <p className="text-xs text-slate-500 mt-1 truncate">
            {activeRun ? activeRun.status.replace('_', ' ') : 'Ready for intake'}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Timetable Integrity</p>
          <p
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              liveClashes.length === 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {liveClashes.length === 0 ? '0 Clashes' : `${liveClashes.length} Issue${liveClashes.length === 1 ? '' : 's'}`}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {liveClashes.length === 0 ? 'Verified deterministically' : 'Needs immediate attention'}
          </p>
        </div>
      </div>

      {/* Main 2-column command grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Intake & clarification panel */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
              Report a disruption
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Describe who or what is unavailable in plain language. The solver starts from the latest committed timetable so cascading fixes remain valid.
            </p>
          </div>

          <form onSubmit={handleFormSubmit} className="space-y-3">
            <label htmlFor="disruption-input" className="sr-only">
              Disruption message
            </label>
            <textarea
              id="disruption-input"
              rows={3}
              maxLength={FIELD_LIMITS.MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder='Example: "Patil sir is on leave after 11" or "Lab 2 PCs are down today"'
              className="w-full bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] focus:border-blue-500 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none outline-none transition-colors"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowTimeShift}
                  onChange={(e) => setAllowTimeShift(e.target.checked)}
                  className="accent-blue-600 rounded w-3.5 h-3.5"
                />
                <span>Allow clash-free time shift if same slot is full</span>
              </label>

              <button
                type="submit"
                disabled={isSubmitting || !message.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Analyzing...' : 'Analyze disruption'}</span>
              </button>
            </div>
          </form>

          {submitError && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-lg text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Clarification prompt when Gemini needs more info */}
          {activeRun?.status === 'clarifying' && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 rounded-lg space-y-3">
              <div className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold">Clarification needed</p>
                  <p className="text-sm text-slate-900 dark:text-slate-100 mt-1">
                    {activeRun.clarificationQuestion || activeRun.summary}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Original: &ldquo;{activeRun.message}&rdquo;
                  </p>
                </div>
              </div>

              {activeRun.clarificationOptions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {activeRun.clarificationOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleClarify(opt)}
                      className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#0D1422] hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-100 border border-amber-300 dark:border-amber-700/50 rounded-md transition-colors cursor-pointer"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={clarificationText}
                  onChange={(e) => setClarificationText(e.target.value)}
                  maxLength={FIELD_LIMITS.CLARIFICATION_MAX}
                  placeholder="Or type exact time / resource..."
                  className="flex-1 bg-white dark:bg-[#0D1422] border border-slate-300 dark:border-[#1E293B] focus:border-amber-500 rounded-md px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                />
                <button
                  type="button"
                  disabled={isSubmitting || !clarificationText.trim()}
                  onClick={() => void handleClarify(clarificationText)}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {/* Quick sample scenario buttons */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#1E293B] space-y-2.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Sample scenarios
            </p>
            <div className="grid grid-cols-1 gap-2">
              {SAMPLE_SCENARIOS.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setMessage(sc.text)}
                  className="text-left p-2.5 bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {sc.label}
                    </span>
                    <span className="text-[11px] text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                      Load
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {sc.hint}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Live committed timetable & active run summary */}
        <section className="lg:col-span-7 space-y-6">
          {/* Active proposal callout */}
          {activeRun && activeRun.status !== 'clarifying' && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={
                        activeRun.status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : activeRun.status === 'pending_approval'
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : activeRun.status === 'no_solution' || activeRun.status === 'error'
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : 'text-blue-600 dark:text-blue-400 font-medium'
                      }
                    >
                      {activeRun.status === 'approved'
                        ? 'Approved & applied'
                        : activeRun.status === 'pending_approval'
                          ? 'Awaiting your approval'
                          : activeRun.status === 'no_solution'
                            ? 'No solution available'
                            : activeRun.status === 'rejected'
                              ? 'Rejected'
                              : activeRun.status === 'error'
                                ? 'Error'
                                : 'Processing'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeRun.affectedClassIds.length} affected
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeRun.changes.length} proposed fix{activeRun.changes.length === 1 ? '' : 'es'}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50 mt-1 break-words">
                    &ldquo;{activeRun.message}&rdquo;
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {activeRun.summary}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('diff')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SplitSquareHorizontal className="w-3.5 h-3.5" />
                  <span>Compare timetables</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tasks')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>Task sheet ({completedSteps}/{totalSteps})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('notices')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Student notice</span>
                </button>
              </div>
            </div>
          )}

          {/* Live timetable table */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Today&apos;s live timetable
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Committed schedule stored in Firestore · {workspace.department}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('availability')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Edit schedule & availability</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">Class</th>
                    <th className="py-2.5 px-4">Subject</th>
                    <th className="py-2.5 px-4">Faculty</th>
                    <th className="py-2.5 px-4">Room</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-sm">
                  {workspace.committedTimetable.map((slot) => {
                    const isModified = Boolean(slot.modifiedByRunId);
                    const isAffected = Boolean(
                      activeRun &&
                        activeRun.status !== 'approved' &&
                        activeRun.affectedClassIds.includes(slot.id)
                    );
                    return (
                      <tr
                        key={slot.id}
                        className={`transition-colors ${
                          isAffected
                            ? 'bg-amber-50/70 dark:bg-amber-950/20'
                            : isModified
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/15'
                              : 'hover:bg-slate-50 dark:hover:bg-[#162033]/50'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {slot.time}
                        </td>
                        <td className="py-3 px-4 text-slate-900 dark:text-slate-100 font-medium whitespace-nowrap">
                          {slot.className}
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          <span>{slot.subject}</span>
                          {slot.sessionKind === 'lab' && (
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              · Lab
                            </span>
                          )}
                          {isAffected && (
                            <span className="ml-2 text-xs text-amber-600 dark:text-amber-400 font-medium">
                              · Affected
                            </span>
                          )}
                          {!isAffected && isModified && (
                            <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                              · Updated
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {slot.faculty}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {slot.room}
                        </td>
                      </tr>
                    );
                  })}
                  {workspace.committedTimetable.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                        No classes scheduled yet. Add slots in the Availability tab.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Revision history summary */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Committed revision log
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {history.length} total
              </span>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Approved timetable changes appear here automatically so cascading disruptions remain auditable.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {history.slice(0, 4).map((rev) => (
                  <div key={rev.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-900 dark:text-slate-100 truncate flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{rev.label}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                        {rev.summary}
                      </p>
                    </div>
                    <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                      {rev.committedByEmail.split('@')[0]}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
