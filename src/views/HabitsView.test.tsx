/**
 * The old checklist, as an older record.
 *
 * Two things are owed to it. What a day held is still said, by the name it had,
 * whatever the list says now. And a list with nothing on it is a sentence and
 * not a checklist: this page is where the ten habits nobody had asked for used
 * to appear, with a count of how many of them had not been done.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { HabitList } from '../store/AppContext';
import { createEmptyDailyData } from '../types';
import type { HabitDefinition } from '../types';
import { HabitsView } from './HabitsView';

const app = vi.hoisted(() => ({
  habits: [] as unknown[],
  habitList: 'uninitialised' as string,
  ticked: {} as Record<string, boolean>,
  isHoliday: false,
  toggleHabit: vi.fn(),
  toggleHoliday: vi.fn(),
}));

const DAY = '2026-01-10';
const NAMES: Record<string, string> = { walk: 'Evening walk', pages: 'Ten pages', 'smoke-free': 'Smoke-free' };

vi.mock('../store/AppContext', () => ({
  useApp: () => ({
    state: { settings: { habits: app.habits, weekStartsOn: 1 }, packs: [], dailyData: {} },
    habitList: app.habitList,
    getHabitLabel: (id: string) => NAMES[id] ?? id,
    getDailyData: () => ({ ...createEmptyDailyData(DAY), habits: app.ticked, isHoliday: app.isHoliday }),
    getHabitStreak: () => 0,
    toggleHabit: app.toggleHabit,
    toggleHoliday: app.toggleHoliday,
    addPack: vi.fn(),
    archivePackById: vi.fn(),
    logPackSession: vi.fn(),
    removePackSession: vi.fn(),
  }),
}));

// Its quotation and its countdown are not what is being asked about, and the
// note has tests of its own (`components/DayNote.test.tsx`).
vi.mock('../components/DailyInspiration', () => ({ DailyInspiration: () => null }));
vi.mock('../components/DayNote', () => ({ DayNote: () => null }));

afterEach(() => {
  cleanup();
  app.toggleHabit.mockClear();
});

const WALK: HabitDefinition = { id: 'walk', label: 'Evening walk', category: 'health' };
const PAGES: HabitDefinition = { id: 'pages', label: 'Ten pages', category: 'learning' };

function show(
  habitList: HabitList,
  { habits = [], ticked = {}, isHoliday = false }: { habits?: HabitDefinition[]; ticked?: Record<string, boolean>; isHoliday?: boolean } = {}
) {
  Object.assign(app, { habitList, habits, ticked, isHoliday });
  return render(<HabitsView selectedDate={DAY} onPrevious={vi.fn()} onNext={vi.fn()} onDateSelect={vi.fn()} />);
}

describe('an empty list', () => {
  it('that was never begun says so, and offers nothing to tick', () => {
    const { container } = show('uninitialised');

    expect(screen.getByText('no habits have been recorded on this device.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/habits completed|\d\/\d/);
    expect(screen.queryByRole('button', { name: /Smoke-free/ })).toBeNull();
  });

  it('that was put away on purpose says that instead, and where the old days are', () => {
    show('empty');

    expect(
      screen.getByText('no habits are on the list. what was ticked before is kept, on its own day.')
    ).toBeInTheDocument();
    expect(screen.queryByText('no habits have been recorded on this device.')).toBeNull();
  });
});

describe('an old day', () => {
  it('says what was ticked on it by name, when none of it is on the list any more', () => {
    show('empty', { ticked: { 'smoke-free': true, pages: true, walk: false } });

    const recorded = screen.getByRole('heading', { name: 'recorded that day' }).closest('section');
    expect(recorded).toHaveTextContent('Smoke-free');
    expect(recorded).toHaveTextContent('Ten pages');
    // Not ticked is not recorded. It is not listed as something that was missed.
    expect(recorded).not.toHaveTextContent('Evening walk');
    // Said, and not a control: a tick taken off something that is on no list
    // could not be put back.
    expect(recorded?.querySelector('button')).toBeNull();
  });

  it('says it beside the list, and counts only what the list holds', () => {
    show('listed', { habits: [WALK], ticked: { walk: true, 'smoke-free': true } });

    expect(screen.getByRole('heading', { name: 'also recorded that day' }).closest('section')).toHaveTextContent('Smoke-free');
    // One of one. It used to be two of one.
    expect(screen.getByText(/habits completed/)).toHaveTextContent('1/1 habits completed');
  });

  it('that was a day off can still be put back to an ordinary one', () => {
    show('empty', { isHoliday: true });

    fireEvent.click(screen.getByRole('button', { name: '○ rest day' }));
    expect(app.toggleHoliday).toHaveBeenCalledWith(DAY);
  });
});

describe('a list with something on it', () => {
  it('is still there to be ticked', () => {
    show('listed', { habits: [WALK, PAGES], ticked: { walk: true } });

    expect(screen.getByText(/habits completed/)).toHaveTextContent('1/2 habits completed');
    // The one that is not done yet.
    fireEvent.click(screen.getByRole('button', { name: 'Mark complete' }));
    expect(app.toggleHabit).toHaveBeenCalledWith(DAY, 'pages');
  });
});
