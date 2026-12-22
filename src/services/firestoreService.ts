import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  FIELD_LIMITS,
  SAMPLE_AVAILABILITY,
  SAMPLE_TIMETABLE,
  type AnalyzeDisruptionResponse,
  type AvailabilityEntry,
  type ChangeProposal,
  type DisruptionRun,
  type NoticeTone,
  type RevisionRecord,
  type TaskCheckpoint,
  type TimetableEntry,
  type WorkspaceDoc,
  createInitialCheckpoints,
} from '../../shared/types.ts';
import { OperationType, db, handleFirestoreError } from '../firebase.ts';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'ws-default';
}

function clamp(text: string | undefined | null, max: number): string {
  return String(text ?? '').slice(0, max);
}

function sanitizeCheckpoints(checkpoints: TaskCheckpoint[]): TaskCheckpoint[] {
  return checkpoints.slice(0, FIELD_LIMITS.MAX_CHECKPOINTS).map((cp) => ({
    id: clamp(cp.id, 40),
    title: clamp(cp.title, 120),
    detail: clamp(cp.detail, 400),
    state: cp.state,
    updatedAt: clamp(cp.updatedAt, 64),
    actorEmail: clamp(cp.actorEmail, FIELD_LIMITS.EMAIL_MAX),
  }));
}

export async function loadOrCreateUserWorkspace(user: User): Promise<WorkspaceDoc> {
  const userEmail = (user.email || '').trim();
  const userRef = doc(db, 'users', user.uid);
  const ownedQuery = query(
    collection(db, 'workspaces'),
    where('ownerUid', '==', user.uid),
    limit(10)
  );

  // 1. Check user profile for active workspace pointer
  let activeWorkspaceId: string | null = null;
  try {
    const profileSnap = await getDoc(userRef);
    if (profileSnap.exists()) {
      activeWorkspaceId = String(profileSnap.data().activeWorkspaceId || '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  if (activeWorkspaceId) {
    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', activeWorkspaceId));
      if (wsSnap.exists()) {
        return { id: wsSnap.id, ...(wsSnap.data() as Omit<WorkspaceDoc, 'id'>) };
      }
    } catch {
      // User may have been removed from shared workspace; fall through to find/create own
    }
  }

  // 2. Look for an owned workspace
  try {
    const ownedSnap = await getDocs(ownedQuery);
    if (!ownedSnap.empty) {
      const first = ownedSnap.docs[0];
      const ws = { id: first.id, ...(first.data() as Omit<WorkspaceDoc, 'id'>) };
      await upsertUserProfile(user, ws.id);
      return ws;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workspaces');
  }

  // 3. Look for a shared workspace where user's email is allowlisted
  if (userEmail) {
    try {
      const sharedQuery = query(
        collection(db, 'workspaces'),
        where('collaboratorEmails', 'array-contains', userEmail),
        limit(10)
      );
      const sharedSnap = await getDocs(sharedQuery);
      if (!sharedSnap.empty) {
        const first = sharedSnap.docs[0];
        const ws = { id: first.id, ...(first.data() as Omit<WorkspaceDoc, 'id'>) };
        await upsertUserProfile(user, ws.id);
        return ws;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'workspaces');
    }
  }

  // 4. Create a fresh workspace seeded with the exact PDF sample timetable & availability
  const wsId = sanitizeId(`ws-${user.uid.slice(0, 16)}`);
  const wsRef = doc(db, 'workspaces', wsId);
  const newWorkspace = {
    ownerUid: user.uid,
    ownerEmail: userEmail,
    name: 'ClassRescue Operations',
    department: "JSPM's RSCOE · Dept. of Computer Engineering",
    collaboratorEmails: [] as string[],
    committedTimetable: SAMPLE_TIMETABLE,
    availability: SAMPLE_AVAILABILITY,
    activeRunId: null as string | null,
    appliedDisruptionCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(wsRef, newWorkspace);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${wsId}`);
  }

  await upsertUserProfile(user, wsId);

  return {
    id: wsId,
    ownerUid: user.uid,
    ownerEmail: userEmail,
    name: newWorkspace.name,
    department: newWorkspace.department,
    collaboratorEmails: [],
    committedTimetable: SAMPLE_TIMETABLE,
    availability: SAMPLE_AVAILABILITY,
    activeRunId: null,
    appliedDisruptionCount: 0,
  };
}

export async function listAccessibleWorkspaces(user: User): Promise<WorkspaceDoc[]> {
  const results = new Map<string, WorkspaceDoc>();
  try {
    const ownedSnap = await getDocs(
      query(collection(db, 'workspaces'), where('ownerUid', '==', user.uid), limit(10))
    );
    ownedSnap.docs.forEach((d) => {
      results.set(d.id, { id: d.id, ...(d.data() as Omit<WorkspaceDoc, 'id'>) });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workspaces');
  }

  if (user.email) {
    try {
      const sharedSnap = await getDocs(
        query(
          collection(db, 'workspaces'),
          where('collaboratorEmails', 'array-contains', user.email),
          limit(10)
        )
      );
      sharedSnap.docs.forEach((d) => {
        results.set(d.id, { id: d.id, ...(d.data() as Omit<WorkspaceDoc, 'id'>) });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'workspaces');
    }
  }

  return Array.from(results.values());
}

export async function upsertUserProfile(user: User, activeWorkspaceId: string): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const email = clamp(user.email || '', FIELD_LIMITS.EMAIL_MAX);
  const displayName = clamp(user.displayName || email.split('@')[0] || 'Coordinator', FIELD_LIMITS.NAME_MAX);
  const wsId = sanitizeId(activeWorkspaceId);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        displayName,
        email,
        activeWorkspaceId: wsId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        activeWorkspaceId: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export function subscribeWorkspace(
  workspaceId: string,
  onData: (ws: WorkspaceDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ id: snap.id, ...(snap.data() as Omit<WorkspaceDoc, 'id'>) });
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeRuns(
  workspaceId: string,
  onData: (runs: DisruptionRun[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/runs`;
  const q = query(
    collection(db, 'workspaces', workspaceId, 'runs'),
    orderBy('updatedAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DisruptionRun, 'id'>) }))
      );
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeHistory(
  workspaceId: string,
  onData: (history: RevisionRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/history`;
  const q = query(
    collection(db, 'workspaces', workspaceId, 'history'),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RevisionRecord, 'id'>) }))
      );
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createAnalyzingRun(params: {
  workspaceId: string;
  user: User;
  message: string;
  clarificationAnswer?: string;
  timetableSnapshot: TimetableEntry[];
  noticeTone: NoticeTone;
}): Promise<string> {
  const runId = sanitizeId(`run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const email = params.user.email || '';
  const initialCheckpoints = createInitialCheckpoints(email).map((cp) =>
    cp.id === 'parse'
      ? { ...cp, state: 'running' as const, detail: 'Sending message to Gemini parser...' }
      : cp
  );

  const batch = writeBatch(db);
  const runRef = doc(db, 'workspaces', params.workspaceId, 'runs', runId);
  const wsRef = doc(db, 'workspaces', params.workspaceId);

  batch.set(runRef, {
    workspaceId: params.workspaceId,
    createdByUid: params.user.uid,
    createdByEmail: email,
    message: clamp(params.message, FIELD_LIMITS.MESSAGE_MAX),
    clarificationAnswer: clamp(params.clarificationAnswer || '', FIELD_LIMITS.CLARIFICATION_MAX),
    status: 'analyzing',
    clarificationQuestion: '',
    clarificationOptions: [],
    summary: 'Analyzing disruption and checking timetable constraints...',
    parsedDisruption: null,
    affectedClassIds: [],
    changes: [],
    rejectedOptions: [],
    unresolvableClasses: [],
    repairedPriorFixes: [],
    clashIssues: [],
    previousSnapshot: params.timetableSnapshot.slice(0, FIELD_LIMITS.MAX_SLOTS),
    proposedSnapshot: params.timetableSnapshot.slice(0, FIELD_LIMITS.MAX_SLOTS),
    studentNotice: '',
    noticeTone: params.noticeTone,
    taskCheckpoints: sanitizeCheckpoints(initialCheckpoints),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(wsRef, {
    activeRunId: runId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${params.workspaceId}/runs/${runId}`);
  }
  return runId;
}

export async function saveRunAnalysisResult(params: {
  workspaceId: string;
  runId: string;
  result: AnalyzeDisruptionResponse;
  clarificationAnswer?: string;
}): Promise<void> {
  const ref = doc(db, 'workspaces', params.workspaceId, 'runs', params.runId);
  try {
    await updateDoc(ref, {
      clarificationAnswer: clamp(params.clarificationAnswer || '', FIELD_LIMITS.CLARIFICATION_MAX),
      status: params.result.status,
      clarificationQuestion: clamp(
        params.result.parsedDisruption.clarificationQuestion,
        FIELD_LIMITS.CLARIFICATION_MAX
      ),
      clarificationOptions: params.result.parsedDisruption.clarificationOptions.slice(0, 6),
      summary: clamp(params.result.summary, FIELD_LIMITS.SUMMARY_MAX),
      parsedDisruption: params.result.parsedDisruption,
      affectedClassIds: params.result.affectedClassIds.slice(0, 20),
      changes: params.result.changes.slice(0, 20),
      rejectedOptions: params.result.rejectedOptions.slice(0, 20),
      unresolvableClasses: params.result.unresolvableClasses.slice(0, 20),
      repairedPriorFixes: params.result.repairedPriorFixes.slice(0, 20),
      clashIssues: params.result.clashIssues.slice(0, 30),
      previousSnapshot: params.result.previousSnapshot.slice(0, FIELD_LIMITS.MAX_SLOTS),
      proposedSnapshot: params.result.proposedSnapshot.slice(0, FIELD_LIMITS.MAX_SLOTS),
      studentNotice: clamp(params.result.studentNotice, FIELD_LIMITS.NOTICE_MAX),
      taskCheckpoints: sanitizeCheckpoints(params.result.taskCheckpoints),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspaceId}/runs/${params.runId}`);
  }
}

export async function markRunError(
  workspaceId: string,
  runId: string,
  message: string,
  checkpoints: TaskCheckpoint[],
  actorEmail: string
): Promise<void> {
  const updatedCheckpoints = checkpoints.map((cp) =>
    cp.state === 'running'
      ? { ...cp, state: 'blocked' as const, detail: clamp(message, 300), updatedAt: new Date().toISOString(), actorEmail }
      : cp
  );
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'runs', runId), {
      status: 'error',
      summary: clamp(message, FIELD_LIMITS.SUMMARY_MAX),
      taskCheckpoints: sanitizeCheckpoints(updatedCheckpoints),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/runs/${runId}`);
  }
}

export async function approveAndCommitRun(params: {
  workspace: WorkspaceDoc;
  run: DisruptionRun;
  user: User;
  editedProposedSnapshot: TimetableEntry[];
  editedChanges: ChangeProposal[];
  studentNotice: string;
}): Promise<void> {
  const committedWithMarkers: TimetableEntry[] = params.editedProposedSnapshot.map((slot) => {
    const changed = params.editedChanges.some((c) => c.slotId === slot.id);
    return changed ? { ...slot, modifiedByRunId: params.run.id } : slot;
  });

  const actorEmail = params.user.email || '';
  const nowIso = new Date().toISOString();
  const completedCheckpoints = params.run.taskCheckpoints.map((cp) =>
    cp.id === 'diff'
      ? {
          ...cp,
          state: 'completed' as const,
          detail: `Approved & committed to live timetable by ${actorEmail}.`,
          updatedAt: nowIso,
          actorEmail,
        }
      : cp
  );

  const revId = sanitizeId(`rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const batch = writeBatch(db);

  batch.update(doc(db, 'workspaces', params.workspace.id), {
    committedTimetable: committedWithMarkers.slice(0, FIELD_LIMITS.MAX_SLOTS),
    appliedDisruptionCount: (params.workspace.appliedDisruptionCount || 0) + 1,
    activeRunId: params.run.id,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'workspaces', params.workspace.id, 'runs', params.run.id), {
    status: 'approved',
    proposedSnapshot: committedWithMarkers.slice(0, FIELD_LIMITS.MAX_SLOTS),
    changes: params.editedChanges.slice(0, 20),
    studentNotice: clamp(params.studentNotice, FIELD_LIMITS.NOTICE_MAX),
    taskCheckpoints: sanitizeCheckpoints(completedCheckpoints),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', params.workspace.id, 'history', revId), {
    workspaceId: params.workspace.id,
    runId: params.run.id,
    committedByUid: params.user.uid,
    committedByEmail: actorEmail,
    label: clamp(params.run.message, 200),
    summary: clamp(params.run.summary, FIELD_LIMITS.SUMMARY_MAX),
    previousTimetable: params.run.previousSnapshot.slice(0, FIELD_LIMITS.MAX_SLOTS),
    newTimetable: committedWithMarkers.slice(0, FIELD_LIMITS.MAX_SLOTS),
    studentNotice: clamp(params.studentNotice, FIELD_LIMITS.NOTICE_MAX),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${params.workspace.id}`);
  }
}

export async function rejectRun(
  workspaceId: string,
  run: DisruptionRun,
  actorEmail: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const updatedCheckpoints = run.taskCheckpoints.map((cp) =>
    cp.id === 'diff'
      ? {
          ...cp,
          state: 'blocked' as const,
          detail: `Proposal rejected by ${actorEmail}. Live timetable unchanged.`,
          updatedAt: nowIso,
          actorEmail,
        }
      : cp
  );
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'runs', run.id), {
      status: 'rejected',
      taskCheckpoints: sanitizeCheckpoints(updatedCheckpoints),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/runs/${run.id}`);
  }
}

export async function updateRunNotice(
  workspaceId: string,
  runId: string,
  studentNotice: string,
  noticeTone: NoticeTone
): Promise<void> {
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'runs', runId), {
      studentNotice: clamp(studentNotice, FIELD_LIMITS.NOTICE_MAX),
      noticeTone,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/runs/${runId}`);
  }
}

export async function updateWorkspaceTimetableAndAvailability(
  workspaceId: string,
  committedTimetable: TimetableEntry[],
  availability: AvailabilityEntry[]
): Promise<void> {
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      committedTimetable: committedTimetable.slice(0, FIELD_LIMITS.MAX_SLOTS),
      availability: availability.slice(0, FIELD_LIMITS.MAX_RESOURCES),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}`);
  }
}

export async function updateWorkspaceCollaborators(
  workspaceId: string,
  collaboratorEmails: string[]
): Promise<void> {
  const cleaned = Array.from(
    new Set(
      collaboratorEmails
        .map((e) => e.trim())
        .filter((e) => e.length >= 3 && e.length <= FIELD_LIMITS.EMAIL_MAX && e.includes('@'))
    )
  ).slice(0, FIELD_LIMITS.MAX_COLLABORATORS);

  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      collaboratorEmails: cleaned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}`);
  }
}

export async function resetWorkspaceToSampleData(workspaceId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      committedTimetable: SAMPLE_TIMETABLE,
      availability: SAMPLE_AVAILABILITY,
      activeRunId: null,
      appliedDisruptionCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}`);
  }
}

export async function switchActiveWorkspaceId(user: User, workspaceId: string): Promise<void> {
  await upsertUserProfile(user, workspaceId);
}
