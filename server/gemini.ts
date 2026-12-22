import { GoogleGenAI } from '@google/genai';
import {
  ALL_TIME_SLOTS,
  type AvailabilityEntry,
  type ChangeProposal,
  type NoticeTone,
  type ParsedDisruption,
  type ParsedTarget,
  type RejectedOption,
  type TimeSlot,
  type TimetableEntry,
  type UnresolvableClass,
} from '../shared/types.ts';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export async function parseDisruptionWithGemini(params: {
  message: string;
  clarificationAnswer?: string;
  allowTimeShift: boolean;
  timetable: TimetableEntry[];
  availability: AvailabilityEntry[];
  priorTargets?: ParsedTarget[];
}): Promise<ParsedDisruption> {
  const ai = getAiClient();

  const knownFaculty = Array.from(
    new Set([
      ...params.timetable.map((t) => t.faculty),
      ...params.availability.filter((a) => a.kind === 'faculty').map((a) => a.name),
    ])
  );
  const knownRooms = Array.from(
    new Set([
      ...params.timetable.map((t) => t.room),
      ...params.availability.filter((a) => a.kind === 'room').map((a) => a.name),
    ])
  );

  const combinedMessage = params.clarificationAnswer
    ? `Original message: "${params.message}"\nCoordinator clarification: "${params.clarificationAnswer}"`
    : params.message;

  const systemInstruction = [
    'You are the disruption intake parser for ClassRescue, a college timetable recovery system.',
    'Today has three academic periods: "10-11" (10:00-11:00), "11-12" (11:00-12:00), and "12-1" (12:00-13:00).',
    'Your job is to extract WHO (faculty) or WHAT (room/lab) is unavailable and during WHICH exact slots.',
    'Rules:',
    '1. Match names accurately to the known faculty or rooms list (e.g., "Patil sir" -> "Patil", "Lab 2 PCs" -> "Lab 2", "Room 303" -> "303").',
    '2. "after 11" or "post 11" means slots ["11-12", "12-1"] (unavailableFrom: 11, unavailableTo: 13).',
    '3. "before 11" means ["10-11"] (unavailableFrom: 10, unavailableTo: 11).',
    '4. "today", "all day", "full day", "down today", or "absent today" means ["10-11", "11-12", "12-1"] (unavailableFrom: 10, unavailableTo: 13).',
    '5. If the message is ambiguous — for example, a faculty member is absent with NO time window given (like "Patil sir won\'t be available" or "Patil is on leave"), OR it does not specify which teacher/room is down — set isAmbiguous to true, provide one short clarificationQuestion, and provide 2 to 4 crisp clarificationOptions. Do NOT guess a missing time window!',
    '6. Exception: hardware/room failure statements like "Lab 2 PCs are down today" explicitly include "today", so isAmbiguous is false.',
    '7. Never invent faculty or room names not in the known lists unless the user literally mentioned an unknown name (in which case ask for clarification).',
    '8. Keep summaryIntent concise and factual (one sentence).',
  ].join('\n');

  const promptPayload = JSON.stringify({
    coordinatorMessage: combinedMessage,
    knownFaculty,
    knownRooms,
    currentTimetable: params.timetable.map((s) => ({
      id: s.id,
      time: s.time,
      className: s.className,
      subject: s.subject,
      faculty: s.faculty,
      room: s.room,
      sessionKind: s.sessionKind,
    })),
    priorActiveDisruptions: params.priorTargets ?? [],
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: promptPayload,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          isAmbiguous: { type: 'boolean' },
          clarificationQuestion: { type: 'string' },
          clarificationOptions: {
            type: 'array',
            items: { type: 'string' },
          },
          summaryIntent: { type: 'string' },
          targets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                kind: { type: 'string', enum: ['faculty', 'room'] },
                unavailableFrom: { type: 'integer' },
                unavailableTo: { type: 'integer' },
                unavailableSlots: {
                  type: 'array',
                  items: { type: 'string', enum: ALL_TIME_SLOTS },
                },
                reason: { type: 'string' },
              },
              required: ['name', 'kind', 'unavailableFrom', 'unavailableTo', 'unavailableSlots', 'reason'],
            },
          },
        },
        required: ['isAmbiguous', 'clarificationQuestion', 'clarificationOptions', 'summaryIntent', 'targets'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while parsing the disruption.');
  }

  const parsed = JSON.parse(rawText) as Omit<ParsedDisruption, 'allowTimeShift'>;
  const sanitizedTargets: ParsedTarget[] = (parsed.targets ?? []).map((t) => ({
    name: String(t.name).trim(),
    kind: t.kind === 'room' ? 'room' : 'faculty',
    unavailableFrom: Number(t.unavailableFrom) || 10,
    unavailableTo: Number(t.unavailableTo) || 13,
    unavailableSlots: (t.unavailableSlots ?? []).filter((s): s is TimeSlot =>
      ALL_TIME_SLOTS.includes(s as TimeSlot)
    ),
    reason: String(t.reason || 'Reported unavailable').slice(0, 240),
  }));

  return {
    isAmbiguous: Boolean(parsed.isAmbiguous),
    clarificationQuestion: String(parsed.clarificationQuestion || '').slice(0, 500),
    clarificationOptions: (parsed.clarificationOptions ?? []).map((o) => String(o).slice(0, 120)).slice(0, 5),
    allowTimeShift: params.allowTimeShift,
    targets: sanitizedTargets,
    summaryIntent: String(parsed.summaryIntent || params.message).slice(0, 400),
  };
}

export async function generateSummaryAndNoticeWithGemini(params: {
  message: string;
  changes: ChangeProposal[];
  rejectedOptions: RejectedOption[];
  unresolvableClasses: UnresolvableClass[];
  tone: NoticeTone;
}): Promise<{ summary: string; studentNotice: string }> {
  const ai = getAiClient();

  const systemInstruction = [
    'You write operational summaries and short WhatsApp-ready student notices for ClassRescue.',
    'STRICT GROUNDING: Mention ONLY the exact classes, times, faculty names, and room names provided in the verified JSON input. NEVER invent a teacher, room, or time slot.',
    'If unresolvableClasses is non-empty, explicitly state which class cannot be fixed and why.',
    'For studentNotice:',
    params.tone === 'formal'
      ? '- Use a polite, concise formal college announcement tone (max 5 lines).'
      : '- Keep it very short and clear for a student WhatsApp group (max 4 lines).',
    '- Always state the affected class, time slot, and updated teacher or room.',
    '- No emojis, no markdown bold asterisks flooding the text, plain readable message.',
    'For summary:',
    '- Write 1-2 crisp sentences explaining what happened, what was changed (and why), or why no solution exists.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: JSON.stringify({
      disruptionReport: params.message,
      verifiedChanges: params.changes,
      rejectedOptions: params.rejectedOptions.slice(0, 8),
      unresolvableClasses: params.unresolvableClasses,
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          studentNotice: { type: 'string' },
        },
        required: ['summary', 'studentNotice'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while drafting the student notice.');
  }

  const parsed = JSON.parse(rawText) as { summary: string; studentNotice: string };
  return {
    summary: String(parsed.summary || '').slice(0, 900),
    studentNotice: String(parsed.studentNotice || '').slice(0, 1100),
  };
}
