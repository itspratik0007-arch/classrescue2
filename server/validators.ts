import { z } from 'zod';
import { ALL_TIME_SLOTS, FIELD_LIMITS } from '../shared/types.ts';

const timeSlotSchema = z.enum(ALL_TIME_SLOTS as [string, ...string[]]);

export const timetableEntrySchema = z.object({
  id: z.string().min(1).max(80),
  time: timeSlotSchema,
  className: z.string().min(1).max(60),
  subject: z.string().min(1).max(100),
  sessionKind: z.enum(['lecture', 'lab']),
  faculty: z.string().min(1).max(80),
  room: z.string().min(1).max(60),
  roomKind: z.enum(['classroom', 'lab']),
  modifiedByRunId: z.string().max(128).optional(),
});

export const availabilityEntrySchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  kind: z.enum(['faculty', 'room']),
  roomKind: z.enum(['classroom', 'lab']).optional(),
  freeWindow: z.string().min(1).max(40),
  freeSlots: z.array(timeSlotSchema).max(10),
});

export const parsedTargetSchema = z.object({
  name: z.string().min(1).max(80),
  kind: z.enum(['faculty', 'room']),
  unavailableFrom: z.number().int().min(0).max(24),
  unavailableTo: z.number().int().min(0).max(24),
  unavailableSlots: z.array(timeSlotSchema).max(10),
  reason: z.string().max(300),
});

export const analyzeRequestSchema = z.object({
  message: z.string().trim().min(2).max(FIELD_LIMITS.MESSAGE_MAX),
  clarificationAnswer: z.string().trim().max(FIELD_LIMITS.CLARIFICATION_MAX).optional(),
  allowTimeShift: z.boolean().optional().default(true),
  timetable: z.array(timetableEntrySchema).max(FIELD_LIMITS.MAX_SLOTS),
  availability: z.array(availabilityEntrySchema).max(FIELD_LIMITS.MAX_RESOURCES),
  priorTargets: z.array(parsedTargetSchema).max(20).optional().default([]),
  actorEmail: z.string().max(FIELD_LIMITS.EMAIL_MAX).optional().default('coordinator'),
  noticeTone: z.enum(['concise', 'formal']).optional().default('concise'),
});

export const draftNoticeRequestSchema = z.object({
  message: z.string().trim().min(1).max(FIELD_LIMITS.MESSAGE_MAX),
  tone: z.enum(['concise', 'formal']).default('concise'),
  changes: z
    .array(
      z.object({
        slotId: z.string().max(80),
        className: z.string().max(60),
        subject: z.string().max(100),
        sessionKind: z.enum(['lecture', 'lab']),
        strategy: z.enum(['swap_faculty', 'swap_room', 'reschedule_slot', 'combined_swap']),
        previousTime: timeSlotSchema,
        newTime: timeSlotSchema,
        previousFaculty: z.string().max(80),
        newFaculty: z.string().max(80),
        previousRoom: z.string().max(60),
        newRoom: z.string().max(60),
        reason: z.string().max(500),
        alternativesNote: z.string().max(400),
      })
    )
    .max(20),
  rejectedOptions: z
    .array(
      z.object({
        slotId: z.string().max(80),
        className: z.string().max(60),
        subject: z.string().max(100),
        candidate: z.string().max(80),
        candidateKind: z.enum(['faculty', 'room']),
        reason: z.string().max(400),
      })
    )
    .max(20)
    .optional()
    .default([]),
  unresolvableClasses: z
    .array(
      z.object({
        slotId: z.string().max(80),
        className: z.string().max(60),
        subject: z.string().max(100),
        time: timeSlotSchema,
        faculty: z.string().max(80),
        room: z.string().max(60),
        reason: z.string().max(500),
      })
    )
    .max(20)
    .optional()
    .default([]),
});
