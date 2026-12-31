/**
 * The words the scene is handed, where they are longer than the specimen.
 *
 * The walkthrough pins the ordinary case. This is what real data does to it:
 * titles that do not fit, areas the owner renamed, a calendar entry with no
 * area, an interval that must survive whatever is cut around it.
 *
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { LIGHT_BANDS } from '../now/viewModel';
import { calendar, commitment, completed, context, event, fact, input, preferences, profile, report, sgt } from './fixtures';
import { presentNow, project } from './index';
import { graphemes } from './text';
import type { Area, ProjectionInput } from './types';

const NOW = '2027-01-12 14:15';
const view = (overrides: Partial<ProjectionInput> = {}, now = NOW) => {
  const moment = input(now, overrides);
  return presentNow(moment, project(moment));
};
const LONG = 'Greenhouse committee annual meeting and seed exchange';

describe('long titles', () => {
  it('are cut for the pill and the row, and whole wherever they are read out or opened', () => {
    const shown = view({ calendar: calendar([event(LONG, '2027-01-12 16:00', '2027-01-12 17:00', ['build'])]) });
    expect(shown.pill.text).toBe('Greenhouse… · in 1h 45m');
    expect(shown.pill.ariaLabel).toBe(`16:00 ${LONG}, in 1 hour 45 minutes. Expand Field Journal`);
    expect(shown.agenda[0]).toMatchObject({ title: 'Greenhouse committee…', fullTitle: LONG });
  });

  it('never cost the pill its interval', () => {
    for (const time of ['14:16', '14:50', '16:00', '23:59']) {
      const { text } = view({ calendar: calendar([event(LONG, `2027-01-12 ${time}`, '2027-01-13 00:30')]) }).pill;
      expect(text.split(' · ')[1].startsWith('in ')).toBe(true);
      expect(graphemes(text).length).toBeLessThanOrEqual(27);
    }
    const now = view({ calendar: calendar([event(LONG, '2027-01-12 14:00', '2027-01-12 17:00')]) });
    expect(now.pill.text).toBe('Greenhouse committee… · now');
  });

  it('have more room on a row that carries no interval', () => {
    const rows = view({
      calendar: calendar([
        event('Quarterly planning review', '2027-01-12 16:00', '2027-01-12 17:00', ['work']),
        event('Quarterly planning review ', '2027-01-12 18:00', '2027-01-12 19:00', ['work'], { ref: 'cal:second' }),
      ]),
    }).agenda;
    expect(rows.map(row => row.title)).toEqual(['Quarterly planning…', 'Quarterly planning review']);
  });

  it('are cut in the headline and the choices, and whole in the action', () => {
    const lease = commitment('Send the signed greenhouse lease back to the council', { dueDay: '2027-01-12' });
    const shown = view({ commitments: [lease] });
    expect(shown.headline).toBe('Send the signed greenhouse lease back to…');
    expect(shown.action?.ariaLabel).toBe('Mark Send the signed greenhouse lease back to the council done');

    const due = { dueMs: sgt('2027-01-12 15:00'), estimateMin: 40 };
    const { choices } = view({ commitments: [{ ...lease, ...due }, commitment('Map scan', due)] });
    expect(choices.map(choice => choice.title)).toEqual(['Map scan', 'Send the signed greenhouse lease…']);
  });

  it('are cut in what was just done, so that what comes next still fits', () => {
    const { item, command } = completed(commitment('Send the signed greenhouse lease back to the council'), '2027-01-12 14:10');
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    expect(view({ commitments: [item], lastCommand: command, calendar: calendar([gym]) }).caption).toBe(
      'Send the signed… done · Gym in 1h 45m'
    );
  });
});

describe('the caption', () => {
  const { item, command } = completed(commitment('Seed list'), '2027-01-12 14:10');

  it('opens with what was done while that can be taken back, whatever the sky says', () => {
    const winter = context('Winter break', '2027-01-10', '2027-01-14', { heading: 'Time together' });
    const undone = { commitments: [item], lastCommand: command };
    expect(view({ ...undone, profile: profile({ contexts: [winter] }) }).caption).toBe('Seed list done · Winter break');
    expect(view(undone)).toMatchObject({ headline: 'Today', caption: 'Seed list done' });
    expect(view({ ...undone, calendar: calendar() }).caption).toBe('Seed list done');
  });

  it('counts the last minute as a minute', () => {
    const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);
    const shown = view({ commitments: [item], lastCommand: command, calendar: calendar([gym]) }, '2027-01-12 15:59:20');
    expect(shown.caption).toBe('Seed list done · Gym in 1m');
  });
});

describe('the last minute before an anchor', () => {
  const gym = event('Gym', '2027-01-12 16:00', '2027-01-12 17:00', ['health']);

  // "now" is only ever said once the clock beside it says 16:00.
  it.each([
    ['15:58:59', 'in 2m', 'in 2 minutes', false],
    ['15:59:00', 'in 1m', 'in 1 minute', false],
    ['15:59:30', 'in 1m', 'in 1 minute', false],
    ['15:59:59', 'in 1m', 'in 1 minute', false],
    ['16:00:00', 'now', 'now', true],
  ])('at %s reads "%s" on the pill, on the row and aloud', (time, label, spoken, ongoing) => {
    const shown = view({ calendar: calendar([gym]) }, `2027-01-12 ${time}`);
    expect(shown.pill).toEqual({
      time: '16:00',
      text: `Gym · ${label}`,
      ariaLabel: `16:00 Gym, ${spoken}. Expand Field Journal`,
    });
    expect(shown.agenda).toHaveLength(1);
    expect(shown.agenda[0]).toMatchObject({ isNext: true, ongoing, interval: ongoing ? 'Now' : `In ${label.slice(3)}` });
    // The sky turns at the same instant the water does.
    expect(shown.headline).toBe(ongoing ? 'Gym' : 'Open until 16:00');
  });

  it('is looked at again exactly when the anchor starts, even if that is not on a whole minute', () => {
    const next = (time: string, start = '16:00') =>
      project(input(`2027-01-12 ${time}`, { calendar: calendar([event('Gym', `2027-01-12 ${start}`, '2027-01-12 17:00')]) })).reevaluateAtMs;
    for (const time of ['15:59:00', '15:59:30', '15:59:59']) expect(next(time)).toBe(sgt('2027-01-12 16:00'));
    expect(next('16:00:00')).toBe(sgt('2027-01-12 16:01'));
    expect(next('16:00:00', '16:00:20')).toBe(sgt('2027-01-12 16:00:20'));
  });
});

describe('areas', () => {
  it('choose the glyph, and an entry with none gets a clock', () => {
    const areas: (Area | null)[] = ['health', 'work', 'family', 'build', 'self', null];
    const events = areas.map((area, index) =>
      event(`Entry ${index}`, `2027-01-12 ${15 + index}:00`, `2027-01-12 ${15 + index}:30`, area === null ? [] : [area])
    );
    const rows = view({ calendar: calendar(events) }).agenda;
    expect(rows.map(row => row.icon)).toEqual(['dumbbell', 'phone', 'house', 'hammer', 'coffee', 'clock']);
    expect(rows.map(row => row.area)).toEqual(areas);
  });

  it('take the first of several for the row', () => {
    const [row] = view({ calendar: calendar([event('Hill walk', '2027-01-12 16:00', '2027-01-12 17:00', ['family', 'health'])]) }).agenda;
    expect(row).toMatchObject({ area: 'family', icon: 'house' });
  });

  it('are called what the owner calls them, keep their colour and place, and never go nameless', () => {
    const labels = { health: 'Body', work: 'Studio', family: '  ', build: 'Making', self: 'Quiet' };
    const { lights } = view({ profile: profile({ preferences: preferences({ labels }) }) });
    expect(lights.map(light => light.label)).toEqual(['Body', 'Studio', 'Family', 'Making', 'Quiet']);
    expect(lights.map(light => light.area)).toEqual(['health', 'work', 'family', 'build', 'self']);
    expect(lights[0]).toMatchObject({ color: '#158555', ariaLabel: 'Body, nothing recorded yet' });
  });

  it('stand at one height per state', () => {
    const { lights } = view({
      evidence: [
        fact('a', '2027-01-12 09:00', ['health']),
        report('n', '2027-01-12 09:00', ['family'], { stance: 'enough' }),
        report('s', '2027-01-12 09:00', ['work'], { stance: 'strain' }),
      ],
    });
    expect(lights.map(light => light.tall)).toEqual([
      LIGHT_BANDS.some,
      LIGHT_BANDS.attention,
      LIGHT_BANDS.enough,
      LIGHT_BANDS.unknown,
      LIGHT_BANDS.unknown,
    ]);
    expect(lights.map(light => light.ariaLabel)).toEqual([
      'Health, some evidence this week',
      'Work, needs attention',
      'Family, enough for now',
      'Build, nothing recorded yet',
      'Self, nothing recorded yet',
    ]);
  });
});

describe('a blank title', () => {
  it('is still a real thing on the list', () => {
    const shown = view({ commitments: [commitment(' ', { dueDay: '2027-01-12' })] });
    expect(shown.headline).toBe('Untitled');
    expect(shown.action?.ariaLabel).toBe('Mark Untitled done');
  });
});
