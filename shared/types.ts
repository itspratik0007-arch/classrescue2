export type TimeSlot = '10-11' | '11-12' | '12-1';

export type RoomKind = 'classroom' | 'lab';
export type SessionKind = 'lecture' | 'lab';
export type ResourceKind = 'faculty' | 'room';

export type RunStatus =
  | 'clarifying'
  | 'analyzing'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'no_solution'
  | 'error';

export type TaskStepState =
  | 'pending'
  | 'running'
  | 'completed'
  | 'needs_input'
  | 'blocked';

export type NoticeTone = 'concise' | 'formal';

export interface TimetableEntry {
  id: string;
  time: TimeSlot;
  className: string;
  subject: string;
  sessionKind: SessionKind;
  faculty: string;
  room: string;
  roomKind: RoomKind;
  modifiedByRunId?: string;
}

export interface AvailabilityEntry {
  id: string;
  name: string;
  kind: ResourceKind;
  roomKind?: RoomKind;
  freeWindow: string; // e.g., "10-12", "11-1", "10-1", "12-1"
  freeSlots: TimeSlot[];
}

export interface ParsedTarget {
  name: string;
  kind: ResourceKind;
  unavailableFrom: number; // 24h-ish academic hour: 10, 11, 12
  unavailableTo: number;   // 11, 12, 13 (1 PM)
  unavailableSlots: TimeSlot[];
  reason: string;
}

export interface ParsedDisruption {
  isAmbiguous: boolean;
  clarificationQuestion: string;
  clarificationOptions: string[];
  allowTimeShift: boolean;
  targets: ParsedTarget[];
  summaryIntent: string;
}

export interface ChangeProposal {
  slotId: string;
  className: string;
  subject: string;
  sessionKind: SessionKind;
  strategy: 'swap_faculty' | 'swap_room' | 'reschedule_slot' | 'combined_swap';
  previousTime: TimeSlot;
  newTime: TimeSlot;
  previousFaculty: string;
  newFaculty: string;
  previousRoom: string;
  newRoom: string;
  reason: string;
  alternativesNote: string;
}

export interface RejectedOption {
  slotId: string;
  className: string;
  subject: string;
  candidate: string;
  candidateKind: ResourceKind;
  reason: string;
}

export interface UnresolvableClass {
  slotId: string;
  className: string;
  subject: string;
  time: TimeSlot;
  faculty: string;
  room: string;
  reason: string;
}

export interface RepairedPriorFix {
  slotId: string;
  className: string;
  subject: string;
  originalRunId: string;
  issue: string;
  action: 'preserved' | 'repaired' | 'invalidated';
  detail: string;
}

export interface ClashIssue {
  severity: 'error' | 'warning';
  code: 'TEACHER_CLASH' | 'CLASS_CLASH' | 'ROOM_CLASH' | 'LAB_REQUIRED' | 'RESOURCE_UNAVAILABLE';
  time: TimeSlot;
  entity: string;
  message: string;
  slotIds: string[];
}

export interface TaskCheckpoint {
  id: string;
  title: string;
  detail: string;
  state: TaskStepState;
  updatedAt: string;
  actorEmail: string;
}

export interface DisruptionRun {
  id: string;
  workspaceId: string;
  createdByUid: string;
  createdByEmail: string;
  message: string;
  clarificationAnswer: string;
  status: RunStatus;
  clarificationQuestion: string;
  clarificationOptions: string[];
  summary: string;
  parsedDisruption: ParsedDisruption | null;
  affectedClassIds: string[];
  changes: ChangeProposal[];
  rejectedOptions: RejectedOption[];
  unresolvableClasses: UnresolvableClass[];
  repairedPriorFixes: RepairedPriorFix[];
  clashIssues: ClashIssue[];
  previousSnapshot: TimetableEntry[];
  proposedSnapshot: TimetableEntry[];
  studentNotice: string;
  noticeTone: NoticeTone;
  taskCheckpoints: TaskCheckpoint[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RevisionRecord {
  id: string;
  workspaceId: string;
  runId: string;
  committedByUid: string;
  committedByEmail: string;
  label: string;
  summary: string;
  previousTimetable: TimetableEntry[];
  newTimetable: TimetableEntry[];
  studentNotice: string;
  createdAt?: unknown;
}

export interface WorkspaceDoc {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  name: string;
  department: string;
  collaboratorEmails: string[];
  committedTimetable: TimetableEntry[];
  availability: AvailabilityEntry[];
  activeRunId: string | null;
  appliedDisruptionCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnalyzeDisruptionRequest {
  message: string;
  clarificationAnswer?: string;
  allowTimeShift?: boolean;
  timetable: TimetableEntry[];
  availability: AvailabilityEntry[];
  priorTargets?: ParsedTarget[];
  actorEmail?: string;
}

export interface AnalyzeDisruptionResponse {
  status: RunStatus;
  parsedDisruption: ParsedDisruption;
  summary: string;
  affectedClassIds: string[];
  changes: ChangeProposal[];
  rejectedOptions: RejectedOption[];
  unresolvableClasses: UnresolvableClass[];
  repairedPriorFixes: RepairedPriorFix[];
  clashIssues: ClashIssue[];
  previousSnapshot: TimetableEntry[];
  proposedSnapshot: TimetableEntry[];
  studentNotice: string;
  taskCheckpoints: TaskCheckpoint[];
}

export const FIELD_LIMITS = {
  NAME_MAX: 120,
  DEPARTMENT_MAX: 160,
  EMAIL_MAX: 254,
  MESSAGE_MAX: 800,
  CLARIFICATION_MAX: 600,
  SUMMARY_MAX: 1000,
  NOTICE_MAX: 1200,
  MAX_COLLABORATORS: 10,
  MAX_SLOTS: 40,
  MAX_RESOURCES: 40,
  MAX_CHECKPOINTS: 10,
} as const;

export const ALL_TIME_SLOTS: TimeSlot[] = ['10-11', '11-12', '12-1'];

export const SLOT_HOURS: Record<TimeSlot, { start: number; end: number; label: string }> = {
  '10-11': { start: 10, end: 11, label: '10:00 – 11:00' },
  '11-12': { start: 11, end: 12, label: '11:00 – 12:00' },
  '12-1': { start: 12, end: 13, label: '12:00 – 13:00' },
};

export function createInitialCheckpoints(actorEmail: string): TaskCheckpoint[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'parse',
      title: 'Understand disruption message',
      detail: 'Extract unavailable faculty or room and effective time window.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
    {
      id: 'impact',
      title: 'Identify affected classes',
      detail: 'Cross-reference current committed timetable and prior fixes.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
    {
      id: 'constraints',
      title: 'Verify availability & room type',
      detail: 'Check free windows and enforce lab-only rules for lab sessions.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
    {
      id: 'solve',
      title: 'Compute clash-free recovery',
      detail: 'Verify zero teacher, class, and room clashes deterministically.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
    {
      id: 'diff',
      title: 'Stage side-by-side timetable diff',
      detail: 'Present previous vs proposed schedule for coordinator approval.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
    {
      id: 'notice',
      title: 'Draft student notice',
      detail: 'Prepare concise WhatsApp-ready announcement for affected class.',
      state: 'pending',
      updatedAt: now,
      actorEmail,
    },
  ];
}

// Exact sample data from AIgnite 2026 Problem Statement (Page 3)
export const SAMPLE_TIMETABLE: TimetableEntry[] = [
  {
    id: 'slot-1',
    time: '10-11',
    className: 'SY-A',
    subject: 'DSA',
    sessionKind: 'lecture',
    faculty: 'Patil',
    room: '301',
    roomKind: 'classroom',
  },
  {
    id: 'slot-2',
    time: '11-12',
    className: 'SY-A',
    subject: 'DBMS Lab',
    sessionKind: 'lab',
    faculty: 'Kulkarni',
    room: 'Lab 2',
    roomKind: 'lab',
  },
  {
    id: 'slot-3',
    time: '11-12',
    className: 'SY-B',
    subject: 'DSA',
    sessionKind: 'lecture',
    faculty: 'Patil',
    room: '302',
    roomKind: 'classroom',
  },
  {
    id: 'slot-4',
    time: '12-1',
    className: 'SY-B',
    subject: 'Maths',
    sessionKind: 'lecture',
    faculty: 'Joshi',
    room: '302',
    roomKind: 'classroom',
  },
];

export const SAMPLE_AVAILABILITY: AvailabilityEntry[] = [
  {
    id: 'res-joshi',
    name: 'Joshi',
    kind: 'faculty',
    freeWindow: '10-12',
    freeSlots: ['10-11', '11-12'],
  },
  {
    id: 'res-deshmukh',
    name: 'Deshmukh',
    kind: 'faculty',
    freeWindow: '11-1',
    freeSlots: ['11-12', '12-1'],
  },
  {
    id: 'res-kulkarni',
    name: 'Kulkarni',
    kind: 'faculty',
    freeWindow: '12-1',
    freeSlots: ['12-1'],
  },
  {
    id: 'res-303',
    name: '303',
    kind: 'room',
    roomKind: 'classroom',
    freeWindow: '10-1',
    freeSlots: ['10-11', '11-12', '12-1'],
  },
  {
    id: 'res-lab1',
    name: 'Lab 1',
    kind: 'room',
    roomKind: 'lab',
    freeWindow: '12-1',
    freeSlots: ['12-1'],
  },
];

export const SAMPLE_SCENARIOS = [
  {
    label: 'Faculty leave after 11',
    text: 'Patil sir is on leave after 11',
    hint: 'Affects SY-B DSA (11-12). Leaves SY-A DSA (10-11) untouched.',
  },
  {
    label: 'Lab 2 PCs down today',
    text: 'Lab 2 PCs are down today',
    hint: 'No lab free at 11-12; rejects Room 303 and evaluates a 12-1 move to Lab 1.',
  },
  {
    label: 'Ambiguous message test',
    text: 'Patil sir won’t be available',
    hint: 'Tests clarification prompt when the time window is missing.',
  },
  {
    label: 'No-solution stress test',
    text: 'Joshi and Deshmukh are on leave all day and Lab 1 is closed',
    hint: 'Demonstrates honest refusal without inventing resources.',
  },
] as const;

export function parseFreeWindowToSlots(windowText: string): TimeSlot[] {
  const cleaned = windowText.trim().replace(/\s+/g, '').replace(/[–—]/g, '-');
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(cleaned);
  if (!match) return [];
  let start = Number(match[1]);
  let end = Number(match[2]);
  if (start >= 1 && start <= 6) start += 12;
  if (end >= 1 && end <= 6) end += 12;
  if (end <= start) return [];

  return ALL_TIME_SLOTS.filter((slot) => {
    const bounds = SLOT_HOURS[slot];
    return bounds.start >= start && bounds.end <= end;
  });
}

export function normalizeResourceName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b(sir|ma'am|mam|prof|dr|mr|mrs|ms|room)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
