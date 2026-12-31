/**
 * What the capture sheet offers after a note is saved.
 *
 * Every suggestion here is derived from the app's own STATE at the moment the
 * sheet opened — the commitment in the sky, the five areas, the parts of a
 * work morning still open. None of them is derived from what the note says:
 * nothing reads the note, and nothing guesses. They are offered as chips; one
 * tap accepts one; nothing applies itself.
 *
 * This is the deterministic half of "voice-derived changes are reviewable
 * proposals" (PLAN §4): with no language service at all, a compact structured
 * chip supplies the identical action.
 */

import { isoWeekday, localDay, minuteOfDay } from '../direction';
import { AREAS, AREA_COLORS } from '../direction/types';
import type { Area } from '../direction/types';
import type { CaptureSuggestion, CapturedNote } from '../pulse/contract';
import {
  addAreaReport,
  completeCommitment,
  removeAreaReport,
  setAreaLink,
  undoLastCommand,
} from '../services/direction';
import type { NowFrame } from './useNow';

export function captureSuggestions(frame: NowFrame | null, afterChange: () => void): CaptureSuggestion[] {
  if (frame === null) return [];
  const { input, projection } = frame;
  const { preferences } = input.profile;
  const suggestions: CaptureSuggestion[] = [];

  // 1. The commitment in the sky. Bound to its revision: if the source moves
  //    before the tap, this id no longer matches and the completion refuses.
  const { actionRef, title } = projection.direction;
  if (actionRef !== undefined) {
    const commitment = input.commitments.find(item => item.ref === actionRef);
    const rev = commitment?.rev ?? '';
    suggestions.push({
      id: `complete:${actionRef}@${rev}`,
      kind: 'complete',
      label: `Mark ${title} done`,
      apply: async () => {
        await completeCommitment(actionRef, Date.now());
        afterChange();
      },
      undo: async () => {
        await undoLastCommand();
        afterChange();
      },
    });
  }

  // 2. The work morning, while it is in force and not yet covered.
  const morning = preferences.workMorning;
  if (morning !== null && morning.enabled) {
    const zone = preferences.timeZone;
    const today = localDay(input.nowMs, zone);
    const minute = minuteOfDay(input.nowMs, zone);
    const weekday = isoWeekday(today);
    const onDay = morning.window.days === undefined || morning.window.days.includes(weekday);
    const inWindow = minute >= morning.window.startMin && minute < morning.window.endMin;
    if (onDay && inWindow) {
      const covered = new Set<string>();
      for (const fact of input.evidence) {
        if (fact.morningPart === undefined) continue;
        if (localDay(fact.observedAt, zone) !== today) continue;
        covered.add(fact.morningPart);
      }
      if (!covered.has('all')) {
        const reported = new Map<string, string>();
        const mark = (part: string, label: string): CaptureSuggestion => ({
          id: `morning:${today}:${part}`,
          kind: 'morning',
          label,
          apply: async (note: CapturedNote) => {
            if (reported.has(part)) return;
            const report = await addAreaReport({
              // Named for the note and the part, so accepting the same chip
              // twice — a double tap, a retry — is one report.
              id: `${note.id}:morning:${part}`,
              areas: ['work'],
              stance: null,
              morningPart: part,
              day: today,
              atMs: Date.now(),
              sourceRef: `pulse:${note.id}`,
            });
            reported.set(part, report.id);
            afterChange();
          },
          undo: async () => {
            const id = reported.get(part);
            if (id === undefined) return;
            await removeAreaReport(id);
            reported.delete(part);
            afterChange();
          },
        });
        suggestions.push(mark('all', `${preferences.labels.work} morning covered`));
        for (const part of morning.parts) {
          if (!covered.has(part.id)) suggestions.push(mark(part.id, part.label));
        }
      }
    }
  }

  // 3. The five areas. A note can belong to several; each tap adds one, and
  //    the link is rewritten whole so two taps can never race into a loss.
  const chosen = new Set<Area>();
  const writeAreas = async (note: CapturedNote) => {
    await setAreaLink(`pulse:${note.id}`, { areas: AREAS.filter(area => chosen.has(area)) });
    afterChange();
  };
  for (const area of AREAS) {
    suggestions.push({
      id: `area:${area}`,
      kind: 'area',
      label: preferences.labels[area],
      color: AREA_COLORS[area],
      apply: async (note: CapturedNote) => {
        chosen.add(area);
        await writeAreas(note);
      },
      undo: async (note: CapturedNote) => {
        chosen.delete(area);
        await writeAreas(note);
      },
    });
  }

  return suggestions;
}
