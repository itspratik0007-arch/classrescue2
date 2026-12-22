import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  DisruptionRun,
  TaskStepState,
  WorkspaceDoc,
} from '../../shared/types.ts';

interface TaskSheetViewProps {
  workspace: WorkspaceDoc;
  runs: DisruptionRun[];
  activeRun: DisruptionRun | null;
  currentUserEmail: string;
  isOwner: boolean;
  onSelectRun: (runId: string) => void;
  onUpdateCollaborators: (emails: string[]) => Promise<void>;
  onNavigateToDiff: () => void;
}

function stateLabel(state: TaskStepState): { text: string; color: string } {
  switch (state) {
    case 'completed':
      return { text: 'Completed', color: 'text-emerald-600 dark:text-emerald-400' };
    case 'running':
      return { text: 'In progress', color: 'text-blue-600 dark:text-blue-400' };
    case 'needs_input':
      return { text: 'Awaiting input', color: 'text-amber-600 dark:text-amber-400' };
    case 'blocked':
      return { text: 'Blocked', color: 'text-rose-600 dark:text-rose-400' };
    default:
      return { text: 'Pending', color: 'text-slate-500' };
  }
}

function StateIcon({ state }: { state: TaskStepState }) {
  switch (state) {
    case 'completed':
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'running':
      return <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />;
    case 'needs_input':
      return <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
    case 'blocked':
      return <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
    default:
      return <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />;
  }
}

export function TaskSheetView({
  workspace,
  runs,
  activeRun,
  currentUserEmail,
  isOwner,
  onSelectRun,
  onUpdateCollaborators,
  onNavigateToDiff,
}: TaskSheetViewProps) {
  const [newEmail, setNewEmail] = useState('');
  const [savingCollab, setSavingCollab] = useState(false);

  async function handleAddCollaborator(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newEmail.trim();
    if (!cleaned || !cleaned.includes('@')) return;
    setSavingCollab(true);
    try {
      await onUpdateCollaborators([...workspace.collaboratorEmails, cleaned]);
      setNewEmail('');
    } finally {
      setSavingCollab(false);
    }
  }

  async function handleRemoveCollaborator(target: string) {
    setSavingCollab(true);
    try {
      await onUpdateCollaborators(workspace.collaboratorEmails.filter((e) => e !== target));
    } finally {
      setSavingCollab(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Task Sheet */}
      <section className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Resumable AI task sheet
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Checkpoints persist in Firestore after every stage so switching accounts or reloading preserves exact state.
            </p>
          </div>
          {activeRun && (activeRun.status === 'pending_approval' || activeRun.status === 'approved') && (
            <button
              type="button"
              onClick={onNavigateToDiff}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>Resume at diff approval</span>
            </button>
          )}
        </div>

        {!activeRun ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No disruption runs logged yet. Submit a disruption on the Operations tab to populate the live checkpoint sheet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
            <div className="px-5 py-3 bg-slate-50 dark:bg-[#0D1422] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="text-slate-900 dark:text-slate-200 font-medium truncate">
                Run: &ldquo;{activeRun.message}&rdquo;
              </span>
              <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                Started by {activeRun.createdByEmail}
              </span>
            </div>

            {activeRun.taskCheckpoints.map((step, index) => {
              const info = stateLabel(step.state);
              const ts = step.updatedAt ? new Date(step.updatedAt) : null;
              const formattedTime =
                ts && !Number.isNaN(ts.getTime())
                  ? ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                  : '—';

              return (
                <div
                  key={step.id}
                  className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#162033]/40 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5">
                      <StateIcon state={step.state} />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-slate-400 dark:text-slate-500 mr-2 tabular-nums">
                          0{index + 1}.
                        </span>
                        {step.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {step.detail}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {step.actorEmail || currentUserEmail} · {formattedTime}
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${info.color}`}>
                    {info.text}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Run History & Cross-Account Handoff */}
      <aside className="lg:col-span-4 space-y-6">
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Disruption runs
          </h3>
          {runs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No runs saved in this workspace yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {runs.map((run) => {
                const selected = activeRun?.id === run.id;
                const done = run.taskCheckpoints.filter((c) => c.state === 'completed').length;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700/70'
                        : 'bg-slate-50 dark:bg-[#0D1422] border-slate-200 dark:border-[#1E293B] hover:bg-slate-100 dark:hover:bg-[#162033]'
                    }`}
                  >
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {run.message}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                      {run.status.replace('_', ' ')} · {done}/{run.taskCheckpoints.length} done
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cross-account handoff
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Add a colleague&apos;s verified Google email so they can sign in and resume this exact timetable and task sheet checkpoint.
            </p>
          </div>

          <div className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] rounded-lg px-3 py-2 break-all">
            Owner: {workspace.ownerEmail}
          </div>

          {isOwner && (
            <form onSubmit={handleAddCollaborator} className="flex items-center gap-2">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="colleague@college.edu"
                className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
              />
              <button
                type="submit"
                disabled={savingCollab || !newEmail.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          )}

          {workspace.collaboratorEmails.length === 0 ? (
            <p className="text-xs text-slate-500">
              No extra coordinator emails added yet (max 10).
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {workspace.collaboratorEmails.map((email) => (
                <li key={email} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-800 dark:text-slate-200 font-mono truncate">
                    {email}
                  </span>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveCollaborator(email)}
                      disabled={savingCollab}
                      aria-label={`Remove ${email}`}
                      className="text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}
