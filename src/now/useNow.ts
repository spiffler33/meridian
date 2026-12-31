/**
 * The real wiring behind Now: the store, the calendar mirror and the clock in,
 * a `NowModel` out.
 *
 * FOUNDATION STUB. It answers the honest neutral frame — the date, "Today",
 * five unknown lights, no anchor — which is also exactly what a profile with
 * nothing in it must show. The integration pass replaces the body with the
 * projection; the shape it returns does not change.
 */

import { useMemo } from 'react';

import { AREAS, AREA_COLORS, DEFAULT_AREA_LABELS } from '../direction/types';
import type { NowModel, NowViewModel } from './viewModel';
import { LIGHT_BANDS, LIGHT_STATE_WORDS } from './viewModel';

export interface UseNowOptions {
  goDirection: () => void;
  goRead: () => void;
  goYear: () => void;
  capture: () => void;
}

function neutralView(now: Date): NowViewModel {
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);
  return {
    ready: true,
    dateLabel,
    headline: 'Today',
    caption: null,
    choices: [],
    pill: { time: null, text: 'Today', ariaLabel: 'Today. Expand Field Journal' },
    agenda: [],
    allDay: [],
    calendarNote: null,
    lights: AREAS.map(area => ({
      area,
      label: DEFAULT_AREA_LABELS[area],
      color: AREA_COLORS[area],
      state: 'unknown',
      tall: LIGHT_BANDS.unknown,
      ariaLabel: `${DEFAULT_AREA_LABELS[area]}, ${LIGHT_STATE_WORDS.unknown}`,
    })),
    action: null,
    backupFailing: false,
  };
}

export function useNow(options: UseNowOptions): NowModel {
  const { goDirection, goRead, goYear, capture } = options;
  return useMemo<NowModel>(
    () => ({
      view: neutralView(new Date()),
      commands: {
        act: () => undefined,
        choose: () => undefined,
        goDirection,
        goRead,
        goYear,
        capture,
      },
      lightDetail: () => null,
      explain: () => null,
    }),
    [goDirection, goRead, goYear, capture]
  );
}
