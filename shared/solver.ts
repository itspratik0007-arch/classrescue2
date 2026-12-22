import {
  ALL_TIME_SLOTS,
  type AvailabilityEntry,
  type ChangeProposal,
  type ClashIssue,
  type ParsedDisruption,
  type ParsedTarget,
  type RejectedOption,
  type RepairedPriorFix,
  type RoomKind,
  type TimeSlot,
  type TimetableEntry,
  type UnresolvableClass,
  normalizeResourceName,
} from './types.ts';

export interface DeterministicSolveResult {
  affectedClassIds: string[];
  changes: ChangeProposal[];
  rejectedOptions: RejectedOption[];
  unresolvableClasses: UnresolvableClass[];
  repairedPriorFixes: RepairedPriorFix[];
  clashIssues: ClashIssue[];
  proposedSnapshot: TimetableEntry[];
  hasUnresolvable: boolean;
}

export function inferRoomKind(roomName: string, fallback?: RoomKind): RoomKind {
  if (fallback) return fallback;
  return /lab/i.test(roomName) ? 'lab' : 'classroom';
}

export function detectClashes(
  timetable: TimetableEntry[],
  unavailableTargets: ParsedTarget[] = []
): ClashIssue[] {
  const issues: ClashIssue[] = [];

  for (const time of ALL_TIME_SLOTS) {
    const inSlot = timetable.filter((s) => s.time === time);

    const byFaculty = new Map<string, TimetableEntry[]>();
    const byClass = new Map<string, TimetableEntry[]>();
    const byRoom = new Map<string, TimetableEntry[]>();

    for (const entry of inSlot) {
      const fKey = normalizeResourceName(entry.faculty);
      const cKey = entry.className.trim().toLowerCase();
      const rKey = normalizeResourceName(entry.room);

      byFaculty.set(fKey, [...(byFaculty.get(fKey) ?? []), entry]);
      byClass.set(cKey, [...(byClass.get(cKey) ?? []), entry]);
      byRoom.set(rKey, [...(byRoom.get(rKey) ?? []), entry]);

      if (entry.sessionKind === 'lab' && inferRoomKind(entry.room, entry.roomKind) !== 'lab') {
        issues.push({
          severity: 'error',
          code: 'LAB_REQUIRED',
          time,
          entity: entry.room,
          message: `${entry.className} ${entry.subject} requires a lab, not classroom ${entry.room}.`,
          slotIds: [entry.id],
        });
      }

      for (const t of unavailableTargets) {
        if (!t.unavailableSlots.includes(time)) continue;
        if (t.kind === 'faculty' && normalizeResourceName(t.name) === fKey) {
          issues.push({
            severity: 'error',
            code: 'RESOURCE_UNAVAILABLE',
            time,
            entity: entry.faculty,
            message: `${entry.faculty} is unavailable during ${time} (${entry.className} ${entry.subject}).`,
            slotIds: [entry.id],
          });
        }
        if (t.kind === 'room' && normalizeResourceName(t.name) === rKey) {
          issues.push({
            severity: 'error',
            code: 'RESOURCE_UNAVAILABLE',
            time,
            entity: entry.room,
            message: `${entry.room} is unavailable during ${time} (${entry.className} ${entry.subject}).`,
            slotIds: [entry.id],
          });
        }
      }
    }

    for (const entries of byFaculty.values()) {
      if (entries.length > 1) {
        issues.push({
          severity: 'error',
          code: 'TEACHER_CLASH',
          time,
          entity: entries[0].faculty,
          message: `Faculty ${entries[0].faculty} has ${entries.length} classes at ${time}: ${entries.map((e) => `${e.className} ${e.subject}`).join(' & ')}.`,
          slotIds: entries.map((e) => e.id),
        });
      }
    }

    for (const entries of byClass.values()) {
      if (entries.length > 1) {
        issues.push({
          severity: 'error',
          code: 'CLASS_CLASH',
          time,
          entity: entries[0].className,
          message: `Class ${entries[0].className} has ${entries.length} lectures at ${time}: ${entries.map((e) => e.subject).join(' & ')}.`,
          slotIds: entries.map((e) => e.id),
        });
      }
    }

    for (const entries of byRoom.values()) {
      if (entries.length > 1) {
        issues.push({
          severity: 'error',
          code: 'ROOM_CLASH',
          time,
          entity: entries[0].room,
          message: `Room ${entries[0].room} is double-booked at ${time}: ${entries.map((e) => `${e.className} ${e.subject}`).join(' & ')}.`,
          slotIds: entries.map((e) => e.id),
        });
      }
    }
  }

  return issues;
}

function isTargetUnavailable(
  name: string,
  kind: 'faculty' | 'room',
  time: TimeSlot,
  targets: ParsedTarget[]
): ParsedTarget | undefined {
  const norm = normalizeResourceName(name);
  return targets.find(
    (t) => t.kind === kind && normalizeResourceName(t.name) === norm && t.unavailableSlots.includes(time)
  );
}

function isResourceListedFree(
  resource: AvailabilityEntry,
  time: TimeSlot,
  schedule: TimetableEntry[],
  ignoreSlotId: string,
  unavailableTargets: ParsedTarget[]
): boolean {
  if (!resource.freeSlots.includes(time)) return false;
  if (isTargetUnavailable(resource.name, resource.kind, time, unavailableTargets)) return false;

  const rNorm = normalizeResourceName(resource.name);
  const busy = schedule.some((s) => {
    if (s.id === ignoreSlotId || s.time !== time) return false;
    return resource.kind === 'faculty'
      ? normalizeResourceName(s.faculty) === rNorm
      : normalizeResourceName(s.room) === rNorm;
  });

  return !busy;
}

function isFacultyFreeAtTime(
  facultyName: string,
  time: TimeSlot,
  schedule: TimetableEntry[],
  availability: AvailabilityEntry[],
  ignoreSlotId: string,
  unavailableTargets: ParsedTarget[]
): boolean {
  if (isTargetUnavailable(facultyName, 'faculty', time, unavailableTargets)) return false;
  const fNorm = normalizeResourceName(facultyName);
  const busy = schedule.some(
    (s) => s.id !== ignoreSlotId && s.time === time && normalizeResourceName(s.faculty) === fNorm
  );
  if (busy) return false;
  const entry = availability.find(
    (a) => a.kind === 'faculty' && normalizeResourceName(a.name) === fNorm
  );
  return Boolean(entry && entry.freeSlots.includes(time));
}

function isClassFreeAtTime(
  className: string,
  time: TimeSlot,
  schedule: TimetableEntry[],
  ignoreSlotId: string
): boolean {
  const cNorm = className.trim().toLowerCase();
  return !schedule.some(
    (s) => s.id !== ignoreSlotId && s.time === time && s.className.trim().toLowerCase() === cNorm
  );
}

function isRoomFreeAtTime(
  roomName: string,
  time: TimeSlot,
  schedule: TimetableEntry[],
  availability: AvailabilityEntry[],
  ignoreSlotId: string,
  unavailableTargets: ParsedTarget[]
): boolean {
  if (isTargetUnavailable(roomName, 'room', time, unavailableTargets)) return false;
  const rNorm = normalizeResourceName(roomName);
  const busy = schedule.some(
    (s) => s.id !== ignoreSlotId && s.time === time && normalizeResourceName(s.room) === rNorm
  );
  if (busy) return false;
  const entry = availability.find(
    (a) => a.kind === 'room' && normalizeResourceName(a.name) === rNorm
  );
  return Boolean(entry && entry.freeSlots.includes(time));
}

function scoreFacultyCandidate(
  candidate: AvailabilityEntry,
  targetTime: TimeSlot,
  workingSchedule: TimetableEntry[]
): number {
  const norm = normalizeResourceName(candidate.name);
  const existingLoad = workingSchedule.filter(
    (s) => normalizeResourceName(s.faculty) === norm
  ).length;
  // Prefer lower load first (so e.g. Deshmukh with 0 classes at 11-12 can be preferred over Joshi who teaches 12-1, both valid!)
  const hasAdjacent = workingSchedule.some((s) => {
    if (normalizeResourceName(s.faculty) !== norm) return false;
    if (targetTime === '10-11' && s.time === '11-12') return true;
    if (targetTime === '11-12' && (s.time === '10-11' || s.time === '12-1')) return true;
    if (targetTime === '12-1' && s.time === '11-12') return true;
    return false;
  });
  return existingLoad * 10 + (hasAdjacent ? 3 : 0);
}

export function solveDisruptionDeterministically(
  timetable: TimetableEntry[],
  availability: AvailabilityEntry[],
  parsed: ParsedDisruption,
  priorTargets: ParsedTarget[] = []
): DeterministicSolveResult {
  const workingSchedule: TimetableEntry[] = timetable.map((slot) => ({ ...slot }));
  const combinedTargets: ParsedTarget[] = [...priorTargets, ...parsed.targets];

  const affectedSlots = workingSchedule.filter((slot) => {
    const fHit = isTargetUnavailable(slot.faculty, 'faculty', slot.time, parsed.targets);
    const rHit = isTargetUnavailable(slot.room, 'room', slot.time, parsed.targets);
    return Boolean(fHit || rHit);
  });

  const affectedClassIds = affectedSlots.map((s) => s.id);
  const changes: ChangeProposal[] = [];
  const rejectedOptions: RejectedOption[] = [];
  const unresolvableClasses: UnresolvableClass[] = [];
  const repairedPriorFixes: RepairedPriorFix[] = [];

  // Track previously modified slots to report whether they remain valid or need repair
  const priorModifiedSlots = timetable.filter((s) => Boolean(s.modifiedByRunId));
  for (const prev of priorModifiedSlots) {
    const stillAffected = affectedSlots.some((a) => a.id === prev.id);
    if (!stillAffected) {
      repairedPriorFixes.push({
        slotId: prev.id,
        className: prev.className,
        subject: prev.subject,
        originalRunId: prev.modifiedByRunId || 'prior',
        issue: 'Checked against new disruption',
        action: 'preserved',
        detail: `Prior fix for ${prev.className} ${prev.subject} (${prev.time}, ${prev.faculty}, ${prev.room}) remains clash-free and valid.`,
      });
    }
  }

  for (const slot of affectedSlots) {
    const fHit = isTargetUnavailable(slot.faculty, 'faculty', slot.time, parsed.targets);
    const rHit = isTargetUnavailable(slot.room, 'room', slot.time, parsed.targets);
    const needsFaculty = Boolean(fHit);
    const needsRoom = Boolean(rHit);
    const isPriorFix = Boolean(slot.modifiedByRunId);

    // Phase A: Attempt direct same-slot replacement first
    let chosenFaculty = slot.faculty;
    let chosenRoom = slot.room;
    let chosenRoomKind: RoomKind = inferRoomKind(slot.room, slot.roomKind);
    let facultyReason = '';
    let roomReason = '';
    let alternativesNote = '';
    let sameSlotOk = true;

    if (needsFaculty) {
      const freeFaculty = availability
        .filter((a) => a.kind === 'faculty')
        .filter((a) => normalizeResourceName(a.name) !== normalizeResourceName(slot.faculty))
        .filter((a) => isResourceListedFree(a, slot.time, workingSchedule, slot.id, combinedTargets))
        .sort(
          (a, b) =>
            scoreFacultyCandidate(a, slot.time, workingSchedule) -
            scoreFacultyCandidate(b, slot.time, workingSchedule)
        );

      // Record why unavailable/busy faculty were rejected
      for (const f of availability.filter((a) => a.kind === 'faculty')) {
        if (normalizeResourceName(f.name) === normalizeResourceName(slot.faculty)) continue;
        if (freeFaculty.some((c) => c.id === f.id)) continue;
        if (!f.freeSlots.includes(slot.time)) {
          rejectedOptions.push({
            slotId: slot.id,
            className: slot.className,
            subject: slot.subject,
            candidate: f.name,
            candidateKind: 'faculty',
            reason: `${f.name} is only listed free during ${f.freeWindow}, not ${slot.time}.`,
          });
        } else if (isTargetUnavailable(f.name, 'faculty', slot.time, combinedTargets)) {
          rejectedOptions.push({
            slotId: slot.id,
            className: slot.className,
            subject: slot.subject,
            candidate: f.name,
            candidateKind: 'faculty',
            reason: `${f.name} is marked unavailable during ${slot.time}.`,
          });
        } else {
          rejectedOptions.push({
            slotId: slot.id,
            className: slot.className,
            subject: slot.subject,
            candidate: f.name,
            candidateKind: 'faculty',
            reason: `${f.name} already has a class scheduled at ${slot.time}.`,
          });
        }
      }

      if (freeFaculty.length > 0) {
        chosenFaculty = freeFaculty[0].name;
        const altNames = freeFaculty.slice(1).map((f) => f.name);
        const existingLoad = workingSchedule.filter(
          (s) => normalizeResourceName(s.faculty) === normalizeResourceName(chosenFaculty)
        ).length;
        facultyReason = `${chosenFaculty} is listed free during ${freeFaculty[0].freeWindow} with ${
          existingLoad === 0 ? 'no other class scheduled' : `${existingLoad} non-overlapping class today`
        }`;
        if (altNames.length > 0) {
          alternativesNote = `Also free at ${slot.time}: ${altNames.join(', ')}.`;
        }
      } else {
        sameSlotOk = false;
      }
    }

    if (needsRoom && sameSlotOk) {
      const roomEntries = availability.filter((a) => a.kind === 'room');
      const freeRooms: AvailabilityEntry[] = [];

      for (const r of roomEntries) {
        if (normalizeResourceName(r.name) === normalizeResourceName(slot.room)) continue;
        const rk = inferRoomKind(r.name, r.roomKind);
        if (slot.sessionKind === 'lab' && rk !== 'lab') {
          rejectedOptions.push({
            slotId: slot.id,
            className: slot.className,
            subject: slot.subject,
            candidate: r.name,
            candidateKind: 'room',
            reason: `Room ${r.name} is an ordinary classroom, and ${slot.subject} requires a lab.`,
          });
          continue;
        }
        if (!isResourceListedFree(r, slot.time, workingSchedule, slot.id, combinedTargets)) {
          if (!r.freeSlots.includes(slot.time)) {
            rejectedOptions.push({
              slotId: slot.id,
              className: slot.className,
              subject: slot.subject,
              candidate: r.name,
              candidateKind: 'room',
              reason: `${r.name} is only free during ${r.freeWindow}, not ${slot.time}.`,
            });
          } else {
            rejectedOptions.push({
              slotId: slot.id,
              className: slot.className,
              subject: slot.subject,
              candidate: r.name,
              candidateKind: 'room',
              reason: `${r.name} is already occupied or unavailable during ${slot.time}.`,
            });
          }
          continue;
        }
        freeRooms.push(r);
      }

      if (freeRooms.length > 0) {
        chosenRoom = freeRooms[0].name;
        chosenRoomKind = inferRoomKind(freeRooms[0].name, freeRooms[0].roomKind);
        roomReason = `${chosenRoom} (${chosenRoomKind}) is free during ${freeRooms[0].freeWindow}`;
        if (freeRooms.length > 1) {
          alternativesNote = [
            alternativesNote,
            `Other free room(s): ${freeRooms.slice(1).map((r) => r.name).join(', ')}.`,
          ]
            .filter(Boolean)
            .join(' ');
        }
      } else {
        sameSlotOk = false;
      }
    }

    if (sameSlotOk && (chosenFaculty !== slot.faculty || chosenRoom !== slot.room)) {
      const idx = workingSchedule.findIndex((s) => s.id === slot.id);
      workingSchedule[idx] = {
        ...workingSchedule[idx],
        faculty: chosenFaculty,
        room: chosenRoom,
        roomKind: chosenRoomKind,
      };
      const strategy: ChangeProposal['strategy'] =
        needsFaculty && needsRoom
          ? 'combined_swap'
          : needsFaculty
            ? 'swap_faculty'
            : 'swap_room';

      changes.push({
        slotId: slot.id,
        className: slot.className,
        subject: slot.subject,
        sessionKind: slot.sessionKind,
        strategy,
        previousTime: slot.time,
        newTime: slot.time,
        previousFaculty: slot.faculty,
        newFaculty: chosenFaculty,
        previousRoom: slot.room,
        newRoom: chosenRoom,
        reason: [facultyReason, roomReason].filter(Boolean).join('; ') + '.',
        alternativesNote,
      });

      if (isPriorFix) {
        repairedPriorFixes.push({
          slotId: slot.id,
          className: slot.className,
          subject: slot.subject,
          originalRunId: slot.modifiedByRunId || 'prior',
          issue: `${needsFaculty ? slot.faculty : slot.room} became unavailable`,
          action: 'repaired',
          detail: `Re-routed to ${chosenFaculty} in ${chosenRoom} at ${slot.time}.`,
        });
      }
      continue;
    }

    // Phase B: Same-slot replacement failed; try clash-free reschedule to another slot if allowed
    let rescheduled = false;
    if (parsed.allowTimeShift) {
      for (const altTime of ALL_TIME_SLOTS) {
        if (altTime === slot.time) continue;
        if (!isClassFreeAtTime(slot.className, altTime, workingSchedule, slot.id)) continue;

        // Check faculty at altTime (prefer original faculty if listed free)
        let altFaculty: string | null = null;
        let altFacultyNote = '';
        if (isFacultyFreeAtTime(slot.faculty, altTime, workingSchedule, availability, slot.id, combinedTargets)) {
          altFaculty = slot.faculty;
          altFacultyNote = `${slot.faculty} is free during ${altTime}`;
        } else if (!needsFaculty && !isTargetUnavailable(slot.faculty, 'faculty', altTime, combinedTargets)) {
          // If the original teacher is not listed in the free table at altTime, do not assume they are free
          altFaculty = null;
        }

        if (!altFaculty) {
          const otherFaculty = availability
            .filter((a) => a.kind === 'faculty')
            .filter((a) => isResourceListedFree(a, altTime, workingSchedule, slot.id, combinedTargets))
            .sort(
              (a, b) =>
                scoreFacultyCandidate(a, altTime, workingSchedule) -
                scoreFacultyCandidate(b, altTime, workingSchedule)
            );
          if (otherFaculty.length > 0) {
            altFaculty = otherFaculty[0].name;
            altFacultyNote = `${altFaculty} is free during ${otherFaculty[0].freeWindow}`;
          }
        }
        if (!altFaculty) continue;

        // Check room at altTime (must match lab requirement!)
        let altRoom: string | null = null;
        let altRoomKind: RoomKind = inferRoomKind(slot.room, slot.roomKind);
        let altRoomNote = '';

        if (
          !isTargetUnavailable(slot.room, 'room', altTime, combinedTargets) &&
          isRoomFreeAtTime(slot.room, altTime, workingSchedule, availability, slot.id, combinedTargets)
        ) {
          altRoom = slot.room;
          altRoomNote = `${slot.room} is free at ${altTime}`;
        } else {
          const matchingRooms = availability
            .filter((a) => a.kind === 'room')
            .filter((a) => (slot.sessionKind === 'lab' ? inferRoomKind(a.name, a.roomKind) === 'lab' : true))
            .filter((a) => isResourceListedFree(a, altTime, workingSchedule, slot.id, combinedTargets));

          if (matchingRooms.length > 0) {
            altRoom = matchingRooms[0].name;
            altRoomKind = inferRoomKind(matchingRooms[0].name, matchingRooms[0].roomKind);
            altRoomNote = `${altRoom} (${altRoomKind}) is free during ${matchingRooms[0].freeWindow}`;
          }
        }

        if (!altRoom) continue;

        const idx = workingSchedule.findIndex((s) => s.id === slot.id);
        workingSchedule[idx] = {
          ...workingSchedule[idx],
          time: altTime,
          faculty: altFaculty,
          room: altRoom,
          roomKind: altRoomKind,
        };

        changes.push({
          slotId: slot.id,
          className: slot.className,
          subject: slot.subject,
          sessionKind: slot.sessionKind,
          strategy: 'reschedule_slot',
          previousTime: slot.time,
          newTime: altTime,
          previousFaculty: slot.faculty,
          newFaculty: altFaculty,
          previousRoom: slot.room,
          newRoom: altRoom,
          reason: `No valid ${slot.sessionKind === 'lab' ? 'lab' : 'replacement'} is free during ${slot.time}. Moved to ${altTime}: ${slot.className} has no class, ${altFacultyNote}, and ${altRoomNote}.`,
          alternativesNote:
            'Same-slot recovery was unavailable; this time shift keeps every prior class and resource clash-free.',
        });

        if (isPriorFix) {
          repairedPriorFixes.push({
            slotId: slot.id,
            className: slot.className,
            subject: slot.subject,
            originalRunId: slot.modifiedByRunId || 'prior',
            issue: `Prior slot ${slot.time} became invalid`,
            action: 'repaired',
            detail: `Shifted to ${altTime} with ${altFaculty} in ${altRoom}.`,
          });
        }

        rescheduled = true;
        break;
      }
    }

    if (!rescheduled) {
      const reason =
        needsRoom && slot.sessionKind === 'lab'
          ? `No free lab is available during ${slot.time} (or any clash-free alternate slot) to replace ${slot.room}. Ordinary classrooms cannot host ${slot.subject}.`
          : needsFaculty
            ? `No free faculty member is available during ${slot.time}${parsed.allowTimeShift ? ' or any clash-free alternate slot' : ''} to cover ${slot.faculty}.`
            : `No free compatible room is available during ${slot.time}${parsed.allowTimeShift ? ' or any clash-free alternate slot' : ''} to replace ${slot.room}.`;

      unresolvableClasses.push({
        slotId: slot.id,
        className: slot.className,
        subject: slot.subject,
        time: slot.time,
        faculty: slot.faculty,
        room: slot.room,
        reason,
      });

      if (isPriorFix) {
        repairedPriorFixes.push({
          slotId: slot.id,
          className: slot.className,
          subject: slot.subject,
          originalRunId: slot.modifiedByRunId || 'prior',
          issue: 'Prior fix invalidated by new disruption',
          action: 'invalidated',
          detail: reason,
        });
      }
    }
  }

  // Final deterministic clash audit over the proposed timetable
  // Only flag unavailability on slots that we could NOT move/fix
  const clashIssues = detectClashes(workingSchedule, combinedTargets);

  return {
    affectedClassIds,
    changes,
    rejectedOptions,
    unresolvableClasses,
    repairedPriorFixes,
    clashIssues,
    proposedSnapshot: workingSchedule,
    hasUnresolvable: unresolvableClasses.length > 0,
  };
}

export function buildFallbackNotice(
  changes: ChangeProposal[],
  unresolvableClasses: UnresolvableClass[],
  tone: 'concise' | 'formal' = 'concise'
): string {
  const lines: string[] = [];

  if (changes.length > 0) {
    if (tone === 'formal') {
      lines.push('Timetable Update Notice — Department of Computer Engineering');
      for (const c of changes) {
        const parts: string[] = [];
        if (c.previousTime !== c.newTime) {
          parts.push(`rescheduled from ${c.previousTime} to ${c.newTime}`);
        } else {
          parts.push(`at ${c.newTime}`);
        }
        if (c.previousFaculty !== c.newFaculty) {
          parts.push(`faculty changed to ${c.newFaculty}`);
        }
        if (c.previousRoom !== c.newRoom) {
          parts.push(`room changed to ${c.newRoom}`);
        }
        lines.push(`• ${c.className} ${c.subject}: ${parts.join(', ')}.`);
      }
      lines.push('Please arrive at the updated room/time accordingly.');
    } else {
      lines.push('Timetable Update:');
      for (const c of changes) {
        const bits: string[] = [];
        if (c.previousTime !== c.newTime) {
          bits.push(`moved ${c.previousTime} -> ${c.newTime}`);
        } else {
          bits.push(c.newTime);
        }
        if (c.previousFaculty !== c.newFaculty) bits.push(`Prof. ${c.newFaculty}`);
        else bits.push(`Prof. ${c.newFaculty}`);
        if (c.previousRoom !== c.newRoom) bits.push(`${c.newRoom} (was ${c.previousRoom})`);
        else bits.push(c.newRoom);
        lines.push(`${c.className} ${c.subject}: ${bits.join(' | ')}`);
      }
    }
  }

  if (unresolvableClasses.length > 0) {
    lines.push(
      tone === 'formal'
        ? `Update Pending: No free replacement is currently available for ${unresolvableClasses.map((u) => `${u.className} ${u.subject} (${u.time})`).join(', ')}. Further instructions will follow.`
        : `Pending: ${unresolvableClasses.map((u) => `${u.className} ${u.subject} (${u.time})`).join(', ')} has no free replacement yet.`
    );
  }

  return lines.join('\n').trim() || 'No timetable changes were required.';
}
