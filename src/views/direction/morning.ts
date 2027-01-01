/**
 * Covering the work morning, or one part of it, and taking that back: the same
 * thing wherever it is done. Direction's own section does it, and so does the
 * Work light (`now/MorningParts.tsx`).
 *
 * A report is filed under its day and its part, so the same tap in both places,
 * or twice in one, is one fact.
 */

import type { DirectionGateway, MorningState } from './gateway';

/** What `morningPart` holds for the whole morning in one. */
export const WHOLE = 'all';

export interface Cover {
  covered: boolean;
  /** The reports that can be taken back. None when it is known some other way. */
  reportIds: string[];
}

export function coverOf(morning: MorningState, part: string): Cover {
  return {
    covered: morning.covered.includes(part),
    reportIds: morning.reports.filter(report => report.part === part).map(report => report.id),
  };
}

export function cover(gateway: DirectionGateway, part: string): Promise<string> {
  return gateway.report({ areas: ['work'], morningPart: part });
}

export async function uncover(gateway: DirectionGateway, reportIds: readonly string[]): Promise<void> {
  for (const id of reportIds) await gateway.retractReport(id);
}
