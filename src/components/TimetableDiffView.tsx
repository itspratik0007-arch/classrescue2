import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { detectClashes, inferRoomKind } from '../../shared/solver.ts';
import {
  ALL_TIME_SLOTS,
  type ChangeProposal,
  type DisruptionRun,
  type TimeSlot,
  type TimetableEntry,
  type WorkspaceDoc,
} from '../../shared/types.ts';

interface TimetableDiffViewProps {
  workspace: WorkspaceDoc;
  activeRun: DisruptionRun | null;
  onApprove: (
    run: DisruptionRun,
    editedProposedSnapshot: TimetableEntry[],
    editedChanges: ChangeProposal[],
    noticeText: string
  ) => Promise<void>;
  onReject: (run: DisruptionRun) => Promise<void>;
  onNavigateToNotices: () => void;
  onNavigateToOperations: () => void;
}

export function TimetableDiffView({
  workspace,
  activeRun,
  onApprove,
  onReject,
  onNavigateToNotices,
  onNavigateToOperations,
}: TimetableDiffViewProps) {
  const [editing, setEditing] = useState(false);
  const [draftSnapshot, setDraftSnapshot] = useState<TimetableEntry[]>([]);
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if (activeRun) {
      setDraftSnapshot(activeRun.proposedSnapshot.map((s) => ({ ...s })));
      setEditing(false);
    }
  }, [activeRun?.id, activeRun?.proposedSnapshot]);

  const facultyOptions = useMemo(() => {
    return Array.from(
      new Set([
        ...workspace.committedTimetable.map((s) => s.faculty),
        ...workspace.availability.filter((a) => a.kind === 'faculty').map((a) => a.name),
      ])
    );
  }, [workspace]);

  const roomOptions = useMemo(() => {
    return Array.from(
      new Set([
        ...workspace.committedTimetable.map((s) => s.room),
        ...workspace.availability.filter((a) => a.kind === 'room').map((a) => a.name),
      ])
    );
  }, [workspace]);

  const liveClashAudit = useMemo(() => {
    if (!activeRun) return [];
    const targets = activeRun.parsedDisruption?.targets ?? [];
    return detectClashes(draftSnapshot, targets);
  }, [draftSnapshot, activeRun]);

  if (!activeRun) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-10 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          No timetable diff staged yet
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Report a disruption on the Operations desk to compare the previous and proposed timetables side by side.
        </p>
        <button
          type="button"
          onClick={onNavigateToOperations}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors cursor-pointer"
        >
          <span>Go to Operations</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const prevMap = new Map(activeRun.previousSnapshot.map((s) => [s.id, s]));
  const hasEdits = draftSnapshot.some((slot) => {
    const prev = prevMap.get(slot.id);
    return (
      prev &&
      (prev.time !== slot.time || prev.faculty !== slot.faculty || prev.room !== slot.room)
    );
  });

  const derivedChanges: ChangeProposal[] = draftSnapshot
    .filter((slot) => {
      const prev = prevMap.get(slot.id);
      return (
        prev &&
        (prev.time !== slot.time || prev.faculty !== slot.faculty || prev.room !== slot.room)
      );
    })
    .map((slot) => {
      const prev = prevMap.get(slot.id)!;
      const existingChange = activeRun.changes.find((c) => c.slotId === slot.id);
      return {
        slotId: slot.id,
        className: slot.className,
        subject: slot.subject,
        sessionKind: slot.sessionKind,
        strategy:
          prev.time !== slot.time
            ? 'reschedule_slot'
            : prev.faculty !== slot.faculty && prev.room !== slot.room
              ? 'combined_swap'
              : prev.faculty !== slot.faculty
                ? 'swap_faculty'
                : 'swap_room',
        previousTime: prev.time,
        newTime: slot.time,
        previousFaculty: prev.faculty,
        newFaculty: slot.faculty,
        previousRoom: prev.room,
        newRoom: slot.room,
        reason: existingChange?.reason || 'Adjusted manually by coordinator before approval.',
        alternativesNote: existingChange?.alternativesNote || '',
      };
    });

  const isTerminal = activeRun.status === 'approved' || activeRun.status === 'rejected';
  const blockingClashes = liveClashAudit.filter((c) => c.severity === 'error');
  const canApprove =
    !isTerminal &&
    activeRun.status !== 'clarifying' &&
    hasEdits &&
    blockingClashes.length === 0 &&
    !committing;

  function updateDraftSlot(slotId: string, patch: Partial<TimetableEntry>) {
    setDraftSnapshot((prev) =>
      prev.map((slot) => {
        if (slot.id !== slotId) return slot;
        const nextRoom = patch.room ?? slot.room;
        const roomMeta = workspace.availability.find(
          (a) => a.kind === 'room' && a.name === nextRoom
        );
        return {
          ...slot,
          ...patch,
          roomKind: inferRoomKind(nextRoom, roomMeta?.roomKind),
        };
      })
    );
  }

  async function handleApproveClick() {
    if (!canApprove || !activeRun) return;
    setCommitting(true);
    try {
      await onApprove(activeRun, draftSnapshot, derivedChanges, activeRun.studentNotice);
    } finally {
      setCommitting(false);
    }
  }

  async function handleRejectClick() {
    if (!activeRun || isTerminal || committing) return;
    setCommitting(true);
    try {
      await onReject(activeRun);
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header summary & approval bar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={
                activeRun.status === 'approved'
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : activeRun.status === 'pending_approval'
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : activeRun.status === 'no_solution'
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 font-semibold'
              }
            >
              {activeRun.status === 'approved'
                ? 'Committed to live timetable'
                : activeRun.status === 'pending_approval'
                  ? 'Pending coordinator approval'
                  : activeRun.status === 'no_solution'
                    ? 'No valid replacement found'
                    : activeRun.status === 'rejected'
                      ? 'Proposal rejected'
                      : activeRun.status}
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {derivedChanges.length} change{derivedChanges.length === 1 ? '' : 's'}
            </span>
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50 break-words">
            &ldquo;{activeRun.message}&rdquo;
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {activeRun.summary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!isTerminal && activeRun.status !== 'clarifying' && (
            <>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editing ? 'Done editing' : 'Adjust manually'}</span>
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={() => setDraftSnapshot(activeRun.proposedSnapshot.map((s) => ({ ...s })))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset edits</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRejectClick}
                disabled={committing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                onClick={handleApproveClick}
                disabled={!canApprove}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{committing ? 'Applying...' : 'Approve & apply update'}</span>
              </button>
            </>
          )}
          {isTerminal && (
            <button
              type="button"
              onClick={onNavigateToNotices}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Open student notice</span>
            </button>
          )}
        </div>
      </div>

      {/* Clash audit banner */}
      <div
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
          blockingClashes.length === 0
            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/50'
            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
        }`}
      >
        <div className="flex items-start gap-3">
          {blockingClashes.length === 0 ? (
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          <div>
            <p
              className={`text-sm font-semibold ${
                blockingClashes.length === 0
                  ? 'text-emerald-800 dark:text-emerald-300'
                  : 'text-rose-800 dark:text-rose-300'
              }`}
            >
              {blockingClashes.length === 0
                ? 'Deterministic clash check passed'
                : `${blockingClashes.length} clash or constraint error${blockingClashes.length === 1 ? '' : 's'} detected`}
            </p>
            {blockingClashes.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Zero teacher double-bookings · Zero class clashes · Zero room clashes · Lab requirements respected.
              </p>
            ) : (
              <ul className="mt-1 space-y-1 text-xs text-rose-700 dark:text-rose-200">
                {blockingClashes.map((c, idx) => (
                  <li key={`${c.code}-${idx}`}>{c.message}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Honest refusal box if unresolvable classes exist */}
      {activeRun.unresolvableClasses.length > 0 && (
        <div className="bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-800/60 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <h3 className="text-sm font-semibold">Unresolvable class(es) — no resource invented</h3>
          </div>
          <div className="divide-y divide-rose-200 dark:divide-rose-900/50">
            {activeRun.unresolvableClasses.map((u) => (
              <div key={u.slotId} className="py-2.5 text-sm">
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {u.className} {u.subject}{' '}
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    ({u.time} · {u.faculty} · {u.room})
                  </span>
                </p>
                <p className="text-xs text-rose-700 dark:text-rose-200 mt-0.5">{u.reason}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Side-by-side Previous vs Proposed Timetable */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Previous timetable
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">Before this update</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3.5">Time</th>
                  <th className="py-2.5 px-3.5">Class</th>
                  <th className="py-2.5 px-3.5">Subject</th>
                  <th className="py-2.5 px-3.5">Faculty</th>
                  <th className="py-2.5 px-3.5">Room</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-sm">
                {activeRun.previousSnapshot.map((slot) => {
                  const proposed = draftSnapshot.find((p) => p.id === slot.id);
                  const changed =
                    proposed &&
                    (proposed.time !== slot.time ||
                      proposed.faculty !== slot.faculty ||
                      proposed.room !== slot.room);
                  return (
                    <tr
                      key={slot.id}
                      className={changed ? 'bg-amber-50/80 dark:bg-amber-950/20' : ''}
                    >
                      <td
                        className={`py-3 px-3.5 font-mono tabular-nums whitespace-nowrap ${
                          proposed && proposed.time !== slot.time
                            ? 'text-amber-700 dark:text-amber-300 line-through'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {slot.time}
                      </td>
                      <td className="py-3 px-3.5 text-slate-900 dark:text-slate-200 font-medium whitespace-nowrap">
                        {slot.className}
                      </td>
                      <td className="py-3 px-3.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {slot.subject}
                      </td>
                      <td
                        className={`py-3 px-3.5 whitespace-nowrap ${
                          proposed && proposed.faculty !== slot.faculty
                            ? 'text-amber-700 dark:text-amber-300 line-through'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {slot.faculty}
                      </td>
                      <td
                        className={`py-3 px-3.5 font-mono tabular-nums whitespace-nowrap ${
                          proposed && proposed.room !== slot.room
                            ? 'text-amber-700 dark:text-amber-300 line-through'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {slot.room}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Proposed timetable
            </h3>
            <span className="text-xs text-emerald-600 dark:text-emerald-400">
              {editing ? 'Manual edit mode active' : 'Changes highlighted'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3.5">Time</th>
                  <th className="py-2.5 px-3.5">Class</th>
                  <th className="py-2.5 px-3.5">Subject</th>
                  <th className="py-2.5 px-3.5">Faculty</th>
                  <th className="py-2.5 px-3.5">Room</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-sm">
                {draftSnapshot.map((slot) => {
                  const prev = prevMap.get(slot.id);
                  const timeChanged = prev && prev.time !== slot.time;
                  const facultyChanged = prev && prev.faculty !== slot.faculty;
                  const roomChanged = prev && prev.room !== slot.room;
                  const changed = Boolean(timeChanged || facultyChanged || roomChanged);
                  const unresolvable = activeRun.unresolvableClasses.some(
                    (u) => u.slotId === slot.id
                  );

                  return (
                    <tr
                      key={slot.id}
                      className={
                        unresolvable
                          ? 'bg-rose-50/80 dark:bg-rose-950/25'
                          : changed
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/20'
                            : ''
                      }
                    >
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {editing && !isTerminal ? (
                          <select
                            value={slot.time}
                            onChange={(e) =>
                              updateDraftSlot(slot.id, { time: e.target.value as TimeSlot })
                            }
                            className="bg-white dark:bg-[#0D1422] border border-slate-300 dark:border-[#334155] rounded px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
                          >
                            {ALL_TIME_SLOTS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`font-mono tabular-nums ${
                              timeChanged
                                ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {slot.time}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-900 dark:text-slate-100 font-medium whitespace-nowrap">
                        {slot.className}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        <span>{slot.subject}</span>
                        {changed && (
                          <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">
                            · Updated
                          </span>
                        )}
                        {unresolvable && !changed && (
                          <span className="ml-2 text-xs text-rose-600 dark:text-rose-400">
                            · Unresolved
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {editing && !isTerminal ? (
                          <select
                            value={slot.faculty}
                            onChange={(e) =>
                              updateDraftSlot(slot.id, { faculty: e.target.value })
                            }
                            className="bg-white dark:bg-[#0D1422] border border-slate-300 dark:border-[#334155] rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {facultyOptions.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={
                              facultyChanged
                                ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {slot.faculty}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {editing && !isTerminal ? (
                          <select
                            value={slot.room}
                            onChange={(e) => updateDraftSlot(slot.id, { room: e.target.value })}
                            className="bg-white dark:bg-[#0D1422] border border-slate-300 dark:border-[#334155] rounded px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
                          >
                            {roomOptions.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`font-mono tabular-nums ${
                              roomChanged
                                ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {slot.room}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Reasoning & Rejected Candidates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Why each change was chosen
          </h3>
          {derivedChanges.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No replacement could be staged without violating availability or room-type constraints.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {derivedChanges.map((ch) => (
                <div key={ch.slotId} className="py-3 space-y-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {ch.className} {ch.subject}{' '}
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ({ch.previousTime !== ch.newTime ? `${ch.previousTime} → ${ch.newTime}` : ch.newTime})
                    </span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {ch.reason}
                  </p>
                  {ch.alternativesNote && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {ch.alternativesNote}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {activeRun.repairedPriorFixes.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-2">
              <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                Cascading check on prior fixes
              </p>
              {activeRun.repairedPriorFixes.map((pf) => (
                <div
                  key={`${pf.slotId}-${pf.originalRunId}`}
                  className="text-xs text-slate-600 dark:text-slate-300"
                >
                  <span
                    className={
                      pf.action === 'preserved'
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : pf.action === 'repaired'
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : 'text-rose-600 dark:text-rose-400 font-medium'
                    }
                  >
                    {pf.action.toUpperCase()}
                  </span>{' '}
                  · {pf.className} {pf.subject}: {pf.detail}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Rejected alternatives & constraints
          </h3>
          {activeRun.rejectedOptions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No candidate resources had to be disqualified during this check.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {activeRun.rejectedOptions.map((rej, idx) => (
                <div key={`${rej.slotId}-${rej.candidate}-${idx}`} className="py-2.5 text-xs">
                  <p className="text-slate-800 dark:text-slate-200 font-medium">
                    {rej.candidate}{' '}
                    <span className="text-slate-500">
                      for {rej.className} {rej.subject}
                    </span>
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">{rej.reason}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
