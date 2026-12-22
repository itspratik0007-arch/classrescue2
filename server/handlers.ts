import {
  buildFallbackNotice,
  solveDisruptionDeterministically,
} from '../shared/solver.ts';
import {
  type AnalyzeDisruptionResponse,
  type ChangeProposal,
  type NoticeTone,
  type RejectedOption,
  type TaskCheckpoint,
  type UnresolvableClass,
  createInitialCheckpoints,
} from '../shared/types.ts';
import {
  generateSummaryAndNoticeWithGemini,
  parseDisruptionWithGemini,
} from './gemini.ts';
import { analyzeRequestSchema, draftNoticeRequestSchema } from './validators.ts';

function updateCheckpoint(
  list: TaskCheckpoint[],
  id: string,
  state: TaskCheckpoint['state'],
  detail: string,
  actorEmail: string
): TaskCheckpoint[] {
  const now = new Date().toISOString();
  return list.map((step) =>
    step.id === id ? { ...step, state, detail, updatedAt: now, actorEmail } : step
  );
}

export async function executeAnalyzeDisruption(body: unknown): Promise<{
  statusCode: number;
  payload: AnalyzeDisruptionResponse | { error: string; code?: string };
}> {
  const parsedInput = analyzeRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    return {
      statusCode: 400,
      payload: {
        error: 'Invalid disruption request payload. Please check the message and timetable fields.',
        code: 'VALIDATION_ERROR',
      },
    };
  }

  const input = parsedInput.data;
  const actorEmail = input.actorEmail || 'coordinator';
  let checkpoints = createInitialCheckpoints(actorEmail);

  // Step 1: Parse disruption with Gemini
  const parsed = await parseDisruptionWithGemini({
    message: input.message,
    clarificationAnswer: input.clarificationAnswer,
    allowTimeShift: input.allowTimeShift,
    timetable: input.timetable as AnalyzeDisruptionResponse['previousSnapshot'],
    availability: input.availability as never,
    priorTargets: input.priorTargets as never,
  });

  if (parsed.isAmbiguous || parsed.targets.length === 0) {
    checkpoints = updateCheckpoint(
      checkpoints,
      'parse',
      'needs_input',
      parsed.clarificationQuestion || 'Need more detail on who/what is unavailable and from what time.',
      actorEmail
    );
    return {
      statusCode: 200,
      payload: {
        status: 'clarifying',
        parsedDisruption: parsed,
        summary:
          parsed.clarificationQuestion ||
          'Please clarify which faculty member or room is unavailable and during which time slot.',
        affectedClassIds: [],
        changes: [],
        rejectedOptions: [],
        unresolvableClasses: [],
        repairedPriorFixes: [],
        clashIssues: [],
        previousSnapshot: input.timetable as AnalyzeDisruptionResponse['previousSnapshot'],
        proposedSnapshot: input.timetable as AnalyzeDisruptionResponse['previousSnapshot'],
        studentNotice: '',
        taskCheckpoints: checkpoints,
      },
    };
  }

  checkpoints = updateCheckpoint(
    checkpoints,
    'parse',
    'completed',
    parsed.targets
      .map((t) => `${t.name} (${t.kind}) unavailable during ${t.unavailableSlots.join(', ')}`)
      .join(' · '),
    actorEmail
  );

  // Steps 2–4: Deterministic impact, constraints, and clash-free solver
  const solverResult = solveDisruptionDeterministically(
    input.timetable as AnalyzeDisruptionResponse['previousSnapshot'],
    input.availability as never,
    parsed,
    input.priorTargets as never
  );

  checkpoints = updateCheckpoint(
    checkpoints,
    'impact',
    'completed',
    solverResult.affectedClassIds.length === 0
      ? 'No scheduled classes are impacted during the reported window.'
      : `${solverResult.affectedClassIds.length} class(es) affected in the current timetable.`,
    actorEmail
  );

  const labRejections = solverResult.rejectedOptions.filter((r) => /requires a lab/i.test(r.reason));
  checkpoints = updateCheckpoint(
    checkpoints,
    'constraints',
    'completed',
    labRejections.length > 0
      ? `Checked free windows; rejected ${labRejections.map((r) => r.candidate).join(', ')} (lab required).`
      : `Evaluated ${input.availability.length} listed resource availability windows and room types.`,
    actorEmail
  );

  const clashErrors = solverResult.clashIssues.filter((i) => i.severity === 'error');
  const status: AnalyzeDisruptionResponse['status'] =
    solverResult.affectedClassIds.length === 0
      ? 'pending_approval'
      : solverResult.changes.length === 0 && solverResult.hasUnresolvable
        ? 'no_solution'
        : 'pending_approval';

  checkpoints = updateCheckpoint(
    checkpoints,
    'solve',
    solverResult.hasUnresolvable && solverResult.changes.length === 0 ? 'blocked' : 'completed',
    solverResult.hasUnresolvable && solverResult.changes.length === 0
      ? `No valid replacement exists for ${solverResult.unresolvableClasses.map((u) => `${u.className} ${u.subject}`).join(', ')}.`
      : clashErrors.length === 0
        ? `Verified 0 teacher, class, and room clashes across ${solverResult.changes.length} proposed change(s).`
        : `${clashErrors.length} unresolved conflict(s) remain flagged transparently.`,
    actorEmail
  );

  checkpoints = updateCheckpoint(
    checkpoints,
    'diff',
    solverResult.changes.length > 0 ? 'needs_input' : solverResult.hasUnresolvable ? 'blocked' : 'completed',
    solverResult.changes.length > 0
      ? 'Awaiting coordinator review and approval on previous vs proposed timetable.'
      : solverResult.hasUnresolvable
        ? 'Cannot stage an update because no conflict-free replacement exists.'
        : 'No timetable modifications required.',
    actorEmail
  );

  // Step 6: Grounded summary & concise student notice via Gemini
  let summary = '';
  let studentNotice = '';

  if (solverResult.affectedClassIds.length === 0) {
    summary = `No classes are scheduled for ${parsed.targets.map((t) => t.name).join(', ')} during ${parsed.targets
      .map((t) => t.unavailableSlots.join(', '))
      .join(' / ')}. Your current timetable stays valid.`;
    studentNotice = 'No timetable changes are needed for today.';
    checkpoints = updateCheckpoint(
      checkpoints,
      'notice',
      'completed',
      'Confirmed no student notice is required.',
      actorEmail
    );
  } else {
    const generated = await generateSummaryAndNoticeWithGemini({
      message: input.message,
      changes: solverResult.changes,
      rejectedOptions: solverResult.rejectedOptions,
      unresolvableClasses: solverResult.unresolvableClasses,
      tone: input.noticeTone as NoticeTone,
    });
    summary = generated.summary;
    studentNotice =
      generated.studentNotice ||
      buildFallbackNotice(solverResult.changes, solverResult.unresolvableClasses, input.noticeTone);
    checkpoints = updateCheckpoint(
      checkpoints,
      'notice',
      'completed',
      'Drafted WhatsApp-ready student notice grounded in verified changes.',
      actorEmail
    );
  }

  return {
    statusCode: 200,
    payload: {
      status,
      parsedDisruption: parsed,
      summary,
      affectedClassIds: solverResult.affectedClassIds,
      changes: solverResult.changes,
      rejectedOptions: solverResult.rejectedOptions,
      unresolvableClasses: solverResult.unresolvableClasses,
      repairedPriorFixes: solverResult.repairedPriorFixes,
      clashIssues: solverResult.clashIssues,
      previousSnapshot: input.timetable as AnalyzeDisruptionResponse['previousSnapshot'],
      proposedSnapshot: solverResult.proposedSnapshot,
      studentNotice,
      taskCheckpoints: checkpoints,
    },
  };
}

export async function executeDraftNotice(body: unknown): Promise<{
  statusCode: number;
  payload: { studentNotice: string; summary: string } | { error: string; code?: string };
}> {
  const parsedInput = draftNoticeRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    return {
      statusCode: 400,
      payload: {
        error: 'Invalid notice draft payload.',
        code: 'VALIDATION_ERROR',
      },
    };
  }

  const input = parsedInput.data;
  const generated = await generateSummaryAndNoticeWithGemini({
    message: input.message,
    changes: input.changes as ChangeProposal[],
    rejectedOptions: input.rejectedOptions as RejectedOption[],
    unresolvableClasses: input.unresolvableClasses as UnresolvableClass[],
    tone: input.tone,
  });

  return {
    statusCode: 200,
    payload: {
      summary: generated.summary,
      studentNotice:
        generated.studentNotice ||
        buildFallbackNotice(
          input.changes as ChangeProposal[],
          input.unresolvableClasses as UnresolvableClass[],
          input.tone
        ),
    },
  };
}

export function mapGeminiError(error: unknown): { statusCode: number; message: string } {
  const msg = error instanceof Error ? error.message : String(error);
  if (/GEMINI_API_KEY/i.test(msg)) {
    return {
      statusCode: 503,
      message: 'Server AI key is not configured yet. Set GEMINI_API_KEY in Settings > Secrets or Vercel environment variables.',
    };
  }
  if (/PERMISSION_DENIED|API_KEY_INVALID|403/i.test(msg)) {
    return {
      statusCode: 403,
      message: 'The configured Gemini API key was rejected. Please verify it in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return {
      statusCode: 429,
      message: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return {
    statusCode: 500,
    message: `Analysis failed: ${msg}`,
  };
}
