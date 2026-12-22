import { useState } from 'react';
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { inferRoomKind } from '../../shared/solver.ts';
import {
  ALL_TIME_SLOTS,
  type AvailabilityEntry,
  type ResourceKind,
  type RoomKind,
  type SessionKind,
  type TimeSlot,
  type TimetableEntry,
  type WorkspaceDoc,
  parseFreeWindowToSlots,
} from '../../shared/types.ts';

interface AvailabilityViewProps {
  workspace: WorkspaceDoc;
  onSave: (timetable: TimetableEntry[], availability: AvailabilityEntry[]) => Promise<void>;
  onResetSample: () => Promise<void>;
}

export function AvailabilityView({
  workspace,
  onSave,
  onResetSample,
}: AvailabilityViewProps) {
  const [timetable, setTimetable] = useState<TimetableEntry[]>(workspace.committedTimetable);
  const [availability, setAvailability] = useState<AvailabilityEntry[]>(workspace.availability);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newTime, setNewTime] = useState<TimeSlot>('10-11');
  const [newClass, setNewClass] = useState('SY-A');
  const [newSubject, setNewSubject] = useState('');
  const [newSessionKind, setNewSessionKind] = useState<SessionKind>('lecture');
  const [newFaculty, setNewFaculty] = useState('');
  const [newRoom, setNewRoom] = useState('');

  const [resName, setResName] = useState('');
  const [resKind, setResKind] = useState<ResourceKind>('faculty');
  const [resRoomKind, setResRoomKind] = useState<RoomKind>('classroom');
  const [resWindow, setResWindow] = useState('11-1');

  function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubject.trim() || !newFaculty.trim() || !newRoom.trim()) return;
    const roomClean = newRoom.trim();
    const next: TimetableEntry = {
      id: `slot-${Date.now().toString(36)}`,
      time: newTime,
      className: newClass.trim() || 'SY-A',
      subject: newSubject.trim(),
      sessionKind: newSessionKind,
      faculty: newFaculty.trim(),
      room: roomClean,
      roomKind: inferRoomKind(roomClean),
    };
    setTimetable((prev) => [...prev, next]);
    setNewSubject('');
    setNewFaculty('');
    setNewRoom('');
    setFeedback('Unsaved changes — click Save changes to persist.');
  }

  function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    if (!resName.trim() || !resWindow.trim()) return;
    const slots = parseFreeWindowToSlots(resWindow);
    if (slots.length === 0) {
      setFeedback('Use a valid free window like "10-12", "11-1", "10-1", or "12-1".');
      return;
    }
    const next: AvailabilityEntry = {
      id: `res-${Date.now().toString(36)}`,
      name: resName.trim(),
      kind: resKind,
      ...(resKind === 'room' ? { roomKind: resRoomKind } : {}),
      freeWindow: resWindow.trim(),
      freeSlots: slots,
    };
    setAvailability((prev) => [...prev, next]);
    setResName('');
    setFeedback('Unsaved changes — click Save changes to persist.');
  }

  async function handleSaveAll() {
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(timetable, availability);
      setFeedback('Timetable and availability matrix saved to Firestore.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    setFeedback(null);
    try {
      await onResetSample();
      setFeedback('Reset workspace to exact PDF sample dataset.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Schedule & resource availability matrix
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            A teacher or room is treated as free only during the periods listed below.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#0D1422] hover:bg-slate-100 dark:hover:bg-[#162033] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to PDF sample</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save changes'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 rounded-lg px-4 py-2.5">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Scheduled classes
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Class</th>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3">Faculty</th>
                  <th className="py-2.5 px-3">Room</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-xs">
                {timetable.map((slot) => (
                  <tr key={slot.id}>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {slot.time}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">
                      {slot.className}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {slot.subject} ({slot.sessionKind})
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{slot.faculty}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 dark:text-slate-200">{slot.room}</td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setTimetable((prev) => prev.filter((item) => item.id !== slot.id));
                          setFeedback('Unsaved changes — click Save changes to persist.');
                        }}
                        aria-label={`Delete ${slot.className} ${slot.subject}`}
                        className="text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAddSlot}
            className="p-4 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1422] grid grid-cols-2 sm:grid-cols-3 gap-2.5"
          >
            <select
              value={newTime}
              onChange={(e) => setNewTime(e.target.value as TimeSlot)}
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            >
              {ALL_TIME_SLOTS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newClass}
              onChange={(e) => setNewClass(e.target.value)}
              placeholder="Class (SY-A)"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Subject (OS)"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <select
              value={newSessionKind}
              onChange={(e) => setNewSessionKind(e.target.value as SessionKind)}
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="lecture">Lecture</option>
              <option value="lab">Lab</option>
            </select>
            <input
              type="text"
              value={newFaculty}
              onChange={(e) => setNewFaculty(e.target.value)}
              placeholder="Faculty"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="Room / Lab"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="col-span-2 sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-200 dark:bg-[#1E293B] hover:bg-slate-300 dark:hover:bg-[#334155] text-slate-900 dark:text-slate-100 rounded transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add class slot</span>
            </button>
          </form>
        </section>

        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Free resource windows
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3">Resource</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Free period</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B] text-xs">
                {availability.map((res) => (
                  <tr key={res.id}>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {res.name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                      {res.kind === 'room' ? `Room (${res.roomKind || 'classroom'})` : 'Faculty'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-600 dark:text-emerald-300">
                      {res.freeWindow}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setAvailability((prev) => prev.filter((item) => item.id !== res.id));
                          setFeedback('Unsaved changes — click Save changes to persist.');
                        }}
                        aria-label={`Delete ${res.name}`}
                        className="text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAddResource}
            className="p-4 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1422] grid grid-cols-2 gap-2.5"
          >
            <input
              type="text"
              value={resName}
              onChange={(e) => setResName(e.target.value)}
              placeholder="Name (e.g., Lab 3)"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={resWindow}
              onChange={(e) => setResWindow(e.target.value)}
              placeholder="Window (10-12)"
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <select
              value={resKind}
              onChange={(e) => setResKind(e.target.value as ResourceKind)}
              className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="faculty">Faculty</option>
              <option value="room">Room / Lab</option>
            </select>
            {resKind === 'room' ? (
              <select
                value={resRoomKind}
                onChange={(e) => setResRoomKind(e.target.value as RoomKind)}
                className="bg-white dark:bg-[#111827] border border-slate-300 dark:border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="classroom">Ordinary classroom</option>
                <option value="lab">Computer lab</option>
              </select>
            ) : (
              <div className="text-[11px] text-slate-500 flex items-center px-1">
                Windows: 10-11, 11-12, 12-1, 10-12, 11-1, 10-1
              </div>
            )}
            <button
              type="submit"
              className="col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-200 dark:bg-[#1E293B] hover:bg-slate-300 dark:hover:bg-[#334155] text-slate-900 dark:text-slate-100 rounded transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add free resource</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
