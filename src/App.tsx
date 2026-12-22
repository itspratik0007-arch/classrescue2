import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  SplitSquareHorizontal,
  Sun,
  X,
} from 'lucide-react';
import {
  type AvailabilityEntry,
  type ChangeProposal,
  type DisruptionRun,
  type NoticeTone,
  type RevisionRecord,
  type TimetableEntry,
  type WorkspaceDoc,
} from '../shared/types.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { AvailabilityView } from './components/AvailabilityView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { NoticesView } from './components/NoticesView.tsx';
import { OperationsView } from './components/OperationsView.tsx';
import { TaskSheetView } from './components/TaskSheetView.tsx';
import { TimetableDiffView } from './components/TimetableDiffView.tsx';
import { auth } from './firebase.ts';
import { analyzeDisruptionApi } from './services/apiClient.ts';
import {
  approveAndCommitRun,
  createAnalyzingRun,
  listAccessibleWorkspaces,
  loadOrCreateUserWorkspace,
  markRunError,
  rejectRun,
  resetWorkspaceToSampleData,
  saveRunAnalysisResult,
  subscribeHistory,
  subscribeRuns,
  subscribeWorkspace,
  switchActiveWorkspaceId,
  updateRunNotice,
  updateWorkspaceCollaborators,
  updateWorkspaceTimetableAndAvailability,
} from './services/firestoreService.ts';

type TabId = 'operations' | 'diff' | 'tasks' | 'notices' | 'availability';
type ThemeMode = 'dark' | 'light';

const NAV_ITEMS: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'operations', label: 'Operations', icon: LayoutDashboard },
  { id: 'diff', label: 'Timetable Diff', icon: SplitSquareHorizontal },
  { id: 'tasks', label: 'Task Sheet', icon: ClipboardList },
  { id: 'notices', label: 'Notices', icon: MessageSquare },
  { id: 'availability', label: 'Availability', icon: CalendarClock },
];

function ClassRescueApp() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return window.localStorage.getItem('classrescue-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceDoc | null>(null);
  const [accessibleWorkspaces, setAccessibleWorkspaces] = useState<WorkspaceDoc[]>([]);
  const [runs, setRuns] = useState<DisruptionRun[]>([]);
  const [history, setHistory] = useState<RevisionRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('operations');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('classrescue-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setWorkspace(null);
      setRuns([]);
      setHistory([]);
      setAccessibleWorkspaces([]);
      setSelectedRunId(null);
      return;
    }

    let cancelled = false;
    setLoadingWorkspace(true);
    void (async () => {
      try {
        const ws = await loadOrCreateUserWorkspace(user);
        const allWs = await listAccessibleWorkspaces(user);
        if (!cancelled) {
          setWorkspace(ws);
          setAccessibleWorkspaces(allWs);
          setSelectedRunId(ws.activeRunId || null);
        }
      } finally {
        if (!cancelled) setLoadingWorkspace(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  const workspaceId = workspace?.id || null;

  useEffect(() => {
    if (!authReady || !user || !workspaceId) return;
    const unsubWs = subscribeWorkspace(workspaceId, (ws) => {
      if (ws) setWorkspace(ws);
    });
    const unsubRuns = subscribeRuns(workspaceId, (list) => {
      setRuns(list);
      setSelectedRunId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    });
    const unsubHistory = subscribeHistory(workspaceId, setHistory);

    return () => {
      unsubWs();
      unsubRuns();
      unsubHistory();
    };
  }, [authReady, user?.uid, workspaceId]);

  const activeRun = useMemo(() => {
    if (!runs.length) return null;
    if (selectedRunId) {
      return runs.find((r) => r.id === selectedRunId) || runs[0];
    }
    return runs[0];
  }, [runs, selectedRunId]);

  const priorApprovedTargets = useMemo(() => {
    return runs
      .filter((r) => r.status === 'approved' && r.parsedDisruption?.targets)
      .flatMap((r) => r.parsedDisruption!.targets);
  }, [runs]);

  async function handleSubmitDisruption(message: string, allowTimeShift: boolean) {
    if (!user || !workspace) return;
    setIsSubmitting(true);
    setSubmitError(null);

    let runId = '';
    try {
      runId = await createAnalyzingRun({
        workspaceId: workspace.id,
        user,
        message,
        timetableSnapshot: workspace.committedTimetable,
        noticeTone: 'concise',
      });
      setSelectedRunId(runId);

      const result = await analyzeDisruptionApi({
        message,
        allowTimeShift,
        timetable: workspace.committedTimetable,
        availability: workspace.availability,
        priorTargets: priorApprovedTargets,
        actorEmail: user.email || 'coordinator',
        noticeTone: 'concise',
      });

      await saveRunAnalysisResult({
        workspaceId: workspace.id,
        runId,
        result,
      });

      if (result.status === 'pending_approval' || result.status === 'no_solution') {
        setActiveTab('diff');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to analyze disruption.';
      setSubmitError(msg);
      if (runId) {
        const fallbackRun = runs.find((r) => r.id === runId);
        await markRunError(
          workspace.id,
          runId,
          msg,
          fallbackRun?.taskCheckpoints || [],
          user.email || 'coordinator'
        ).catch(() => {});
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmitClarification(
    run: DisruptionRun,
    answer: string,
    allowTimeShift: boolean
  ) {
    if (!user || !workspace) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const result = await analyzeDisruptionApi({
        message: run.message,
        clarificationAnswer: answer,
        allowTimeShift,
        timetable: workspace.committedTimetable,
        availability: workspace.availability,
        priorTargets: priorApprovedTargets,
        actorEmail: user.email || 'coordinator',
        noticeTone: run.noticeTone || 'concise',
      });

      await saveRunAnalysisResult({
        workspaceId: workspace.id,
        runId: run.id,
        result,
        clarificationAnswer: answer,
      });

      if (result.status === 'pending_approval' || result.status === 'no_solution') {
        setActiveTab('diff');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not resume clarification.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleApproveRun(
    run: DisruptionRun,
    editedProposedSnapshot: TimetableEntry[],
    editedChanges: ChangeProposal[],
    noticeText: string
  ) {
    if (!user || !workspace) return;
    await approveAndCommitRun({
      workspace,
      run,
      user,
      editedProposedSnapshot,
      editedChanges,
      studentNotice: noticeText,
    });
  }

  async function handleRejectRun(run: DisruptionRun) {
    if (!user || !workspace) return;
    await rejectRun(workspace.id, run, user.email || 'coordinator');
  }

  async function handleSaveNotice(runId: string, notice: string, tone: NoticeTone) {
    if (!workspace) return;
    await updateRunNotice(workspace.id, runId, notice, tone);
  }

  async function handleSaveSchedule(
    timetable: TimetableEntry[],
    availability: AvailabilityEntry[]
  ) {
    if (!workspace) return;
    await updateWorkspaceTimetableAndAvailability(workspace.id, timetable, availability);
  }

  async function handleResetSample() {
    if (!workspace) return;
    await resetWorkspaceToSampleData(workspace.id);
  }

  async function handleUpdateCollaborators(emails: string[]) {
    if (!workspace) return;
    await updateWorkspaceCollaborators(workspace.id, emails);
  }

  async function handleSwitchWorkspace(targetId: string) {
    if (!user || targetId === workspace?.id) return;
    const found = accessibleWorkspaces.find((w) => w.id === targetId);
    if (!found) return;
    await switchActiveWorkspaceId(user, targetId);
    setWorkspace(found);
    setSelectedRunId(found.activeRunId || null);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex items-center justify-center text-slate-500 dark:text-slate-400 text-sm">
        Initializing ClassRescue...
      </div>
    );
  }

  if (!user) {
    return <AuthGate theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (loadingWorkspace || !workspace) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex items-center justify-center text-slate-500 dark:text-slate-400 text-sm">
        Loading your synced workspace...
      </div>
    );
  }

  const isOwner = workspace.ownerUid === user.uid;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Operations';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-slate-200 dark:border-[#1E293B]">
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display whitespace-nowrap">
          ClassRescue
        </span>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-blue-50 dark:bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#111827] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {accessibleWorkspaces.length > 1 && (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-[#1E293B] space-y-1.5">
          <label htmlFor="ws-switcher" className="text-[11px] text-slate-500 block">
            Synced workspace
          </label>
          <select
            id="ws-switcher"
            value={workspace.id}
            onChange={(e) => void handleSwitchWorkspace(e.target.value)}
            className="w-full bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-[#1E293B] rounded-md px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
          >
            {accessibleWorkspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.ownerUid === user.uid ? 'My workspace' : `Shared: ${ws.ownerEmail}`}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="p-4 border-t border-slate-200 dark:border-[#1E293B] space-y-2.5">
        <div className="min-w-0 pb-1">
          <p className="text-xs font-medium text-slate-900 dark:text-slate-200 truncate">
            {user.displayName || 'Coordinator'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono truncate">{user.email}</p>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}</span>
        </button>

        <button
          type="button"
          onClick={() => void signOut(auth)}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out / switch account</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex transition-colors">
      {/* Desktop sidebar */}
      <aside className="hidden md:block w-[248px] shrink-0 bg-white dark:bg-[#0B101D] border-r border-slate-200 dark:border-[#1E293B] sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-[260px] bg-white dark:bg-[#0B101D] border-r border-slate-200 dark:border-[#1E293B] h-full">
            {SidebarContent}
          </div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-slate-900/40 dark:bg-black/60 cursor-pointer"
          />
        </div>
      )}

      {/* Main viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-slate-50/95 dark:bg-[#090D16]/95 backdrop-blur border-b border-slate-200 dark:border-[#1E293B] px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation"
              className="md:hidden text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white p-1.5 rounded-md border border-slate-200 dark:border-[#1E293B] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 whitespace-nowrap hidden sm:inline">
                ClassRescue
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('operations')}
            className="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New disruption
          </button>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6">
          {activeTab === 'operations' && (
            <OperationsView
              workspace={workspace}
              activeRun={activeRun}
              history={history}
              isSubmitting={isSubmitting}
              submitError={submitError}
              onSubmitDisruption={handleSubmitDisruption}
              onSubmitClarification={handleSubmitClarification}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'diff' && (
            <TimetableDiffView
              workspace={workspace}
              activeRun={activeRun}
              onApprove={handleApproveRun}
              onReject={handleRejectRun}
              onNavigateToNotices={() => setActiveTab('notices')}
              onNavigateToOperations={() => setActiveTab('operations')}
            />
          )}

          {activeTab === 'tasks' && (
            <TaskSheetView
              workspace={workspace}
              runs={runs}
              activeRun={activeRun}
              currentUserEmail={user.email || ''}
              isOwner={isOwner}
              onSelectRun={setSelectedRunId}
              onUpdateCollaborators={handleUpdateCollaborators}
              onNavigateToDiff={() => setActiveTab('diff')}
            />
          )}

          {activeTab === 'notices' && (
            <NoticesView activeRun={activeRun} onSaveNotice={handleSaveNotice} />
          )}

          {activeTab === 'availability' && (
            <AvailabilityView
              key={String(workspace.updatedAt || workspace.committedTimetable.length)}
              workspace={workspace}
              onSave={handleSaveSchedule}
              onResetSample={handleResetSample}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClassRescueApp />
    </ErrorBoundary>
  );
}
