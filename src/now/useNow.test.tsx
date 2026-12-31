/**
 * Now, end to end below the screen: real journal events in, the words the lake
 * shows out.
 *
 * Nothing between the store and the view model is mocked. A Tower item is
 * created through the data API, its due time and estimate are recorded on its
 * area link, the calendar is a mirror like the one the app reads, and the
 * clock is pinned to the two mornings docs/meridian-2027/ACCEPTANCE.md walks
 * through. What is asserted is what the owner would read — and, for a
 * completion, what was written, and how many times.
 *
 * Synthetic data only.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

import type { CalendarMirror } from '../lib/calendar';
import { closeDb, peekOutbox } from '../lib/db';
import type { OutboxRecord } from '../lib/db';
import { ENTITY, resetSession } from '../lib/entities';
import type { JournalEvent } from '../lib/journal';
import { createPulse, createTowerItem, getTowerItems } from '../services/data';
import { saveContext, savePreferences, setAreaLink } from '../services/direction';
import { useNow } from './useNow';
import type { UseNowOptions } from './useNow';

const SGT = 'Asia/Singapore';

/** Friday 1 January 2027, 08:15 in Singapore. */
const NEW_YEAR_MORNING = Date.parse('2027-01-01T00:15:00.000Z');
/** Tuesday 12 January 2027, 14:15 in Singapore. */
const TUESDAY_AFTERNOON = Date.parse('2027-01-12T06:15:00.000Z');

function at(day: string, time: string): string {
  // Singapore has no daylight saving: a fixed +08:00 is exact.
  return new Date(`${day}T${time}:00+08:00`).toISOString();
}

/** A current mirror for the Tuesday: three fictional calendars, three plans. */
function tuesdayMirror(): CalendarMirror {
  return {
    generatedAt: TUESDAY_AFTERNOON - 5 * 60_000,
    window: { start: '2027-01-05', end: '2027-02-09' },
    calendars: ['fitness', 'office', 'house'],
    events: [
      { id: 'evt-gym', calendar: 'fitness', title: 'Gym', start: at('2027-01-12', '16:00'), end: at('2027-01-12', '17:00'), allDay: false, location: null },
      { id: 'evt-call', calendar: 'office', title: 'Team call', start: at('2027-01-12', '17:30'), end: at('2027-01-12', '18:00'), allDay: false, location: null },
      { id: 'evt-home', calendar: 'house', title: 'Home', start: at('2027-01-12', '19:00'), end: at('2027-01-12', '20:00'), allDay: false, location: null },
    ],
  };
}

function options(mirror: CalendarMirror | null): UseNowOptions {
  return {
    calendar: { mirror, loaded: true, configured: mirror !== null, error: null, stale: false },
    goDirection: () => undefined,
    goRead: () => undefined,
    goYear: () => undefined,
    capture: () => undefined,
  };
}

/**
 * Mount, and let the first rebuild and the session's own announcements land
 * inside act: the first read hydrates the session, the fold announces itself,
 * and the hook answers with one more (identical) rebuild on the next task.
 */
async function mount(mirror: CalendarMirror | null) {
  const hook = renderHook(() => useNow(options(mirror)));
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await waitFor(() => expect(hook.result.current.view.ready).toBe(true));
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return hook;
}

async function written(): Promise<{ type: string; entity: string; entityId: string }[]> {
  const events = await peekOutbox<JournalEvent & OutboxRecord>();
  return events.map(({ type, entity, entityId }) => ({ type, entity, entityId }));
}

beforeEach(() => {
  resetSession();
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(async () => {
  vi.useRealTimers();
  resetSession();
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('meridian');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
    request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
  });
});

describe('a profile with nothing in it', () => {
  it('shows the honest neutral frame: the date, Today, five unknown lights, no invented event', async () => {
    vi.setSystemTime(NEW_YEAR_MORNING);
    await savePreferences({ timeZone: SGT }, 'device');

    const { result } = await mount(null);

    const { view } = result.current;
    expect(view.dateLabel).toBe('Friday, 1 January');
    expect(view.headline).toBe('Today');
    expect(view.pill.time).toBeNull();
    expect(view.pill.text).toBe('Today');
    expect(view.agenda).toEqual([]);
    expect(view.action).toBeNull();
    expect(view.lights.map(light => light.state)).toEqual(['unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
    expect(view.lights.map(light => light.label)).toEqual(['Health', 'Work', 'Family', 'Build', 'Self']);
    // Nothing was written to produce it, and a device-only setting never reaches the journal.
    expect(await written()).toEqual([]);
  });

  it('draws the lake before it has anything to say', () => {
    vi.setSystemTime(NEW_YEAR_MORNING);
    const { result, unmount } = renderHook(() => useNow(options(null)));

    expect(result.current.view.ready).toBe(false);
    expect(result.current.view.lights).toHaveLength(5);
    expect(result.current.view.pill.text).toBe('Today');
    unmount();
  });
});

describe('the first morning of the year, with a break in force', () => {
  it('opens on the break, not on a work agenda', async () => {
    vi.setSystemTime(NEW_YEAR_MORNING);
    await savePreferences(
      {
        timeZone: SGT,
        // A weekday morning lens is set up — and Friday 1 January is a weekday.
        workMorning: {
          enabled: true,
          window: { startMin: 480, endMin: 840, days: [1, 2, 3, 4, 5] },
          parts: [{ id: 'replies', label: 'Replies' }],
        },
      },
      'journal'
    );
    await saveContext(
      {
        label: 'Winter break',
        heading: 'Time together',
        startDay: '2026-12-31',
        endDay: '2027-01-04',
        zone: SGT,
        areas: ['family', 'self'],
        effect: 'protect',
        strength: 'soft',
      },
      'journal'
    );

    const { result } = await mount(null);

    expect(result.current.view.dateLabel).toBe('Friday, 1 January');
    expect(result.current.view.headline).toBe('Time together');
    expect(result.current.view.action).toBeNull();
    const why = result.current.explain();
    expect(why?.influences.map(influence => influence.label)).toEqual(['Winter break']);
  });
});

describe('Tuesday 12 January, 14:15', () => {
  async function seed(): Promise<string> {
    vi.setSystemTime(TUESDAY_AFTERNOON - 60 * 60_000);
    await savePreferences(
      { timeZone: SGT, mappings: { calendars: { fitness: ['health'], office: ['work'], house: ['family'] } } },
      'journal'
    );
    const item = await createTowerItem({ text: 'Project sign-off' });
    await setAreaLink(`tower:${item.id}`, {
      areas: ['build'],
      dueAtMs: Date.parse(at('2027-01-12', '17:00')),
      estimateMin: 20,
    });
    vi.setSystemTime(TUESDAY_AFTERNOON);
    return item.id;
  }

  it('puts the sign-off in the sky and the gym on the water', async () => {
    await seed();

    const { result } = await mount(tuesdayMirror());

    const { view } = result.current;
    expect(view.dateLabel).toBe('Tuesday, 12 January');
    expect(view.headline).toBe('Project sign-off');
    expect(view.caption).toBe('20 min · Due by 17:00');
    expect(view.pill.time).toBe('16:00');
    expect(view.pill.text).toBe('Gym · in 1h 45m');
    expect(view.pill.ariaLabel).toBe('16:00 Gym, in 1 hour 45 minutes. Expand Field Journal');
    expect(view.agenda.map(row => `${row.time} ${row.title}`)).toEqual(['16:00 Gym', '17:30 Team call', '19:00 Home']);
    expect(view.agenda.map(row => row.icon)).toEqual(['dumbbell', 'phone', 'house']);
    expect(view.agenda[0].isNext).toBe(true);
    expect(view.agenda[0].interval).toBe('In 1h 45m');
    expect(view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Project sign-off done' });
    expect(view.calendarNote).toBeNull();
  });

  it('completes once on a double tap, opens the afternoon, and undoes to exactly one item', async () => {
    const id = await seed();

    const { result } = await mount(tuesdayMirror());
    expect(result.current.view.headline).toBe('Project sign-off');
    const before = (await written()).length;

    // A double tap: two calls in the same turn.
    act(() => {
      result.current.commands.act();
      result.current.commands.act();
    });
    await waitFor(() => expect(result.current.view.headline).toBe('Open until 16:00'));

    // One completion event, on the Tower item itself — the existing source action.
    const completion = (await written()).slice(before);
    expect(completion).toEqual([{ type: 'upsert', entity: ENTITY.towerItem, entityId: id }]);
    expect(result.current.view.action).toEqual({ kind: 'undo', ariaLabel: 'Undo Project sign-off' });
    expect(result.current.view.pill.text).toBe('Gym · in 1h 45m');

    // The gym was on the calendar; nothing has made it something that happened.
    const health = result.current.view.lights.find(light => light.area === 'health');
    expect(health?.state).toBe('unknown');
    // Completing a Build commitment is evidence for Build, and only for Build.
    const build = result.current.view.lights.find(light => light.area === 'build');
    expect(build?.state).not.toBe('unknown');

    // The second tap of a natural double tap arrives after the write has
    // landed, when the same spot on the paper has become Undo. It is not heard.
    vi.setSystemTime(TUESDAY_AFTERNOON + 200);
    act(() => result.current.commands.act());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(result.current.view.headline).toBe('Open until 16:00');
    expect((await written()).slice(before)).toHaveLength(1);

    // A moment later it is a decision, and it is heard.
    vi.setSystemTime(TUESDAY_AFTERNOON + 1_500);
    act(() => result.current.commands.act());
    await waitFor(() => expect(result.current.view.headline).toBe('Project sign-off'));

    expect(result.current.view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Project sign-off done' });
    const items = await getTowerItems(true);
    expect(items.filter(item => item.text === 'Project sign-off')).toHaveLength(1);
    expect(items[0].status).toBe('active');
    expect(items[0].doneAt).toBeUndefined();
  });

  it('never claims the afternoon is open when the calendar cannot be read', async () => {
    const id = await seed();

    const { result } = await mount(null);
    expect(result.current.view.headline).toBe('Project sign-off');
    expect(result.current.view.pill.text).toBe('Today');
    expect(result.current.view.calendarNote).not.toBeNull();

    act(() => result.current.commands.act());
    await waitFor(() => expect(result.current.view.action?.kind).toBe('undo'));

    // Done, with nothing known about the rest of the day: no "Open until".
    expect(result.current.view.headline.startsWith('Open until')).toBe(false);
    expect(id.length).toBeGreaterThan(0);
  });
});

describe('one thing finished and the next already in the sky', () => {
  it('keeps the undo for the first while the check belongs to the second, and takes back exactly that one', async () => {
    vi.setSystemTime(TUESDAY_AFTERNOON - 60 * 60_000);
    await savePreferences({ timeZone: SGT }, 'journal');
    const first = await createTowerItem({ text: 'Seed list' });
    await setAreaLink(`tower:${first.id}`, { areas: ['build'], dueAtMs: Date.parse(at('2027-01-12', '15:30')), estimateMin: 10 });
    const second = await createTowerItem({ text: 'Rota for the open day' });
    await setAreaLink(`tower:${second.id}`, { areas: ['work'], dueAtMs: Date.parse(at('2027-01-12', '18:00')), estimateMin: 10 });
    vi.setSystemTime(TUESDAY_AFTERNOON);

    const { result } = await mount(tuesdayMirror());
    expect(result.current.view.headline).toBe('Seed list');
    // Nothing has been done yet, so there is nothing earlier to take back.
    expect(result.current.view.earlierUndo).toBeNull();
    const before = (await written()).length;

    act(() => result.current.commands.act());
    await waitFor(() => expect(result.current.view.headline).toBe('Rota for the open day'));

    // The check now belongs to the second. The undo for the first is still there.
    expect(result.current.view.action).toEqual({ kind: 'complete', ariaLabel: 'Mark Rota for the open day done' });
    expect(result.current.view.earlierUndo).toEqual({ label: 'Undo Seed list', ariaLabel: 'Undo Seed list' });

    // Not heard in the moment the first command has just landed...
    vi.setSystemTime(TUESDAY_AFTERNOON + 200);
    act(() => result.current.commands.undo());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(result.current.view.headline).toBe('Rota for the open day');

    // ...and heard a moment later: the first is back, once, and the second untouched.
    vi.setSystemTime(TUESDAY_AFTERNOON + 1_500);
    act(() => result.current.commands.undo());
    await waitFor(() => expect(result.current.view.headline).toBe('Seed list'));
    expect(result.current.view.earlierUndo).toBeNull();

    const items = await getTowerItems(true);
    expect(items.map(item => `${item.text}: ${item.status}`).sort()).toEqual([
      'Rota for the open day: active',
      'Seed list: active',
    ]);
    // Two writes in all, both on the first item: done, and not done.
    expect((await written()).slice(before)).toEqual([
      { type: 'upsert', entity: ENTITY.towerItem, entityId: first.id },
      { type: 'upsert', entity: ENTITY.towerItem, entityId: first.id },
    ]);
  });
});

describe('two things that cannot both be done', () => {
  async function seedConflict(): Promise<{ a: string; b: string }> {
    vi.setSystemTime(TUESDAY_AFTERNOON - 60 * 60_000);
    await savePreferences({ timeZone: SGT }, 'journal');
    const a = await createTowerItem({ text: 'Proof the programme' });
    await setAreaLink(`tower:${a.id}`, { areas: ['work'], dueAtMs: Date.parse(at('2027-01-12', '15:00')), estimateMin: 40 });
    const b = await createTowerItem({ text: 'Rig the lights' });
    await setAreaLink(`tower:${b.id}`, { areas: ['build'], dueAtMs: Date.parse(at('2027-01-12', '15:10')), estimateMin: 40 });
    vi.setSystemTime(TUESDAY_AFTERNOON);
    return { a: `tower:${a.id}`, b: `tower:${b.id}` };
  }

  it('asks once, and a choice pins one and leaves the other exactly as it was', async () => {
    const { a, b } = await seedConflict();

    const { result } = await mount(tuesdayMirror());
    expect(result.current.view.choices.map(choice => choice.ref).sort()).toEqual([a, b].sort());
    // Nothing can be completed from a question.
    expect(result.current.view.action).toBeNull();
    const before = (await written()).length;

    act(() => result.current.commands.choose(b));
    await waitFor(() => expect(result.current.view.choices).toEqual([]));

    expect(result.current.view.headline).toBe('Rig the lights');
    // One write: the pin. The other was not pinned, so there was nothing to take off it.
    expect((await written()).slice(before)).toEqual([{ type: 'upsert', entity: ENTITY.areaLink, entityId: b }]);
    // Nothing was finished, cancelled or moved.
    const items = await getTowerItems(true);
    expect(items.map(item => item.status)).toEqual(['active', 'active']);
  });

  it('changes its mind cleanly: choosing the other takes the pin off the first', async () => {
    const { a, b } = await seedConflict();
    // Both pinned is the question again, not an answer.
    await setAreaLink(a, { pinned: true });
    await setAreaLink(b, { pinned: true });

    const { result } = await mount(tuesdayMirror());
    expect(result.current.view.choices).toHaveLength(2);
    const before = (await written()).length;

    act(() => result.current.commands.choose(a));
    await waitFor(() => expect(result.current.view.choices).toEqual([]));

    expect(result.current.view.headline).toBe('Proof the programme');
    // The other's pin came off; the chosen one's was already on.
    expect((await written()).slice(before)).toEqual([{ type: 'upsert', entity: ENTITY.areaLink, entityId: b }]);
  });

  it('will not pin something that is not one of the two on offer', async () => {
    await seedConflict();
    const stray = await createTowerItem({ text: 'Something else entirely' });

    const { result } = await mount(tuesdayMirror());
    const before = (await written()).length;

    act(() => result.current.commands.choose(`tower:${stray.id}`));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect((await written()).slice(before)).toEqual([]);
    expect(result.current.view.choices).toHaveLength(2);
  });
});

describe('something said a few seconds after the minute turned', () => {
  it('counts at once, as something that happened — not at the next minute, and not as a plan', async () => {
    vi.setSystemTime(TUESDAY_AFTERNOON);
    await savePreferences({ timeZone: SGT }, 'device');
    const { result } = await mount(null);
    expect(result.current.view.lights.find(light => light.area === 'self')?.state).toBe('unknown');

    // Half a minute later, with no tick in between: a note, given an area by the owner.
    vi.setSystemTime(TUESDAY_AFTERNOON + 30_000);
    const note = await createPulse('Back on the water');
    await setAreaLink(`pulse:${note.id}`, { areas: ['self'] });

    await waitFor(() => expect(result.current.view.lights.find(light => light.area === 'self')?.state).toBe('some'));
    const detail = result.current.lightDetail('self');
    expect(detail?.account).not.toContain('planned');
    expect(detail?.account).not.toContain('not confirmed');
  });
});
