/**
 * Habits on the screen, against a stand-in port.
 *
 * The port is the fixture in `dev/habitFixture.ts`: the same four writes the
 * app has, kept in memory, which can be made to wait or to fail. Nothing here
 * tests how a day is judged, which is the engine's; it tests that what the port
 * says is what is shown, that a tap asks for exactly one thing, and that
 * nothing reads as done before it is kept.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Area } from '../direction/types';
import { openLayer, openLayers, resetLayersForTest } from '../lib/layers';
import { FIXTURES } from './dev/fixtures';
import { byHand, byNote, createHabitFixture } from './dev/habitFixture';
import type { HabitFixture } from './dev/habitFixture';
import { EVERY_STATE, ORDINARY, TUESDAY } from './dev/habitScenarios';
import { openHabitOn } from './habitLayer';
import type { HabitsPort } from './habitPorts';
import { RIPPLE_MS } from './Lights';
import { atLevel } from './levels';
import { NowView } from './NowView';
import { rippleArea } from './ripple';
import { DOUBLE_TAP_MS } from './useHabits';
import type { NowModel, NowViewModel } from './viewModel';

// ============================================================================
// The scene, with habits in it
// ============================================================================

const { habits: fixture } = FIXTURES;

function modelOf(habits: HabitsPort, view: Partial<NowViewModel> = {}): NowModel {
  return {
    view: { ...fixture.view, ...view },
    commands: {
      act: vi.fn(),
      undo: vi.fn(),
      choose: vi.fn(),
      goDirection: vi.fn(),
      goRead: vi.fn(),
      goYear: vi.fn(),
      capture: vi.fn(),
    },
    lightDetail: fixture.lightDetail,
    explain: () => null,
    habits,
  };
}

/** A port whose writes wait to be let go, one at a time. */
function gated(port: HabitFixture): HabitFixture & { land: () => Promise<void>; fail: () => Promise<void> } {
  const waiting: { land: () => void; fail: () => void }[] = [];
  const gate =
    <Args extends unknown[]>(write: (...args: Args) => Promise<void>) =>
    async (...args: Args) => {
      await new Promise<void>((resolve, reject) => {
        waiting.push({ land: resolve, fail: () => reject(new Error('The store refused.')) });
      });
      await write(...args);
    };
  const next = (how: 'land' | 'fail') =>
    act(async () => {
      waiting.shift()?.[how]();
      await Promise.resolve();
    });
  return {
    ...port,
    check: gate(port.check),
    uncheck: gate(port.uncheck),
    markMissed: gate(port.markMissed),
    retract: gate(port.retract),
    land: () => next('land'),
    fail: () => next('fail'),
  };
}

const light = (name: RegExp) => within(screen.getByRole('group', { name: 'The five lights' })).getByRole('button', { name });
const openLight = (name: RegExp) => fireEvent.click(light(name));
const sheet = (name: string) => screen.getByRole('dialog', { name });
const circle = (title: string, within_: HTMLElement = screen.getByRole('dialog')) =>
  within(within_).getByRole('checkbox', { name: new RegExp(`^${title}, `) });
const rowOf = (title: string) => {
  const row = circle(title).closest('li');
  if (row === null) throw new Error(`${title} has no row`);
  return row;
};
const ring = (element: HTMLElement) => element.querySelector<HTMLElement>('.hab-ring')!;
const openRow = (title: string) =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: new RegExp(`^${title}.*Open its month$`) }));
const ripples = () => document.querySelectorAll('.now-ripple').length;

/** The write lands, the port says so, and everything that rests on it is drawn again. */
const settled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
/** The browser reports a Back on a later task. */
const historySettled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 60)));
/** Long enough that the next tap is a decision and not the second half of the last one. */
const aMoment = () => act(() => vi.advanceTimersByTime(DOUBLE_TAP_MS + 1));

/** As if the page had just been opened. */
function startAgain(): void {
  cleanup();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
}

let stillness = false;

beforeEach(() => {
  startAgain();
  stillness = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: stillness && query.includes('reduce') }));
  // The clock a double tap is judged by, and no other.
  vi.useFakeTimers({ toFake: ['performance'] });
});

afterEach(() => {
  startAgain();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ============================================================================
// A light
// ============================================================================

describe('a light’s first tap', () => {
  it('is its habits: each with today’s circle, this month’s days and its run', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    openLight(/^Health/);

    const health = sheet('Health');
    const rows = within(within(health).getByRole('list', { name: 'Health today' })).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      'Walk after supper11 days in January · 11 days in a row · 18 before thatOpen its month',
      'Harbour swim1 of 3 this week5 days in January · 5 weeks in a rowOpen its month',
      'Stretch5 days in January · 2 days in a row · 3 before thatOpen its month',
      'Lights out by eleven9 days in January · last run 23 daysOpen its month',
    ]);
    // A sentence there is nothing to count in is said under them, and has no circle.
    expect(within(health).getByText('Move most days, gently.').closest('ul')).toHaveClass('hab-words');
    expect(within(health).getAllByRole('checkbox')).toHaveLength(4);
    expect(within(health).getAllByRole('checkbox').map(box => box.getAttribute('aria-checked'))).toEqual(Array(4).fill('false'));
  });

  it('never gives a share, a nought, a debt or a word of praise', () => {
    render(<NowView model={modelOf(createHabitFixture(EVERY_STATE))} />);
    openLight(/^Health/);
    const words = sheet('Health').textContent ?? '';
    expect(words).not.toMatch(/%|!|\b0\b/);
    expect(words).not.toMatch(/streak|missed|overdue|behind|left|remaining|to go|well done|great|keep it up/i);
  });

  it('keeps how the week has gone under them, one tap deeper, and says nothing twice', () => {
    const model = modelOf(createHabitFixture(ORDINARY));
    render(<NowView model={model} />);
    openLight(/^Health/);
    const health = sheet('Health');
    expect(health).not.toHaveTextContent('Two sessions this week');
    expect(within(health).queryByRole('list', { name: 'The last seven days' })).toBeNull();

    const more = within(health).getByRole('button', { name: 'This week' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(health).toHaveTextContent('Two sessions this week, and one more on the calendar for 16:00.');
    expect(health).toHaveTextContent('Swam at the harbour pool');
    expect(within(health).getByRole('list', { name: 'The last seven days' })).toBeInTheDocument();
    fireEvent.click(within(health).getByRole('button', { name: '28 days' }));
    expect(within(health).getByRole('list', { name: 'The last 28 days' })).toBeInTheDocument();
    // The direction is one of the sentences above it, word for word.
    expect(within(health).getAllByText('Move most days, gently.')).toHaveLength(1);
    fireEvent.click(within(health).getByRole('button', { name: 'Open Year' }));
    expect(model.commands.goYear).toHaveBeenCalledTimes(1);
  });

  it('says why first, when the light is asking for something', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    openLight(/^Build, needs attention/);
    const build = sheet('Build');
    expect(build).toHaveTextContent(/Needs attention.*Two sessions this week.*Send the kite drawings/);
    fireEvent.click(within(build).getByRole('button', { name: 'This week' }));
    expect(within(build).getAllByText(/^Two sessions this week/)).toHaveLength(1);
  });

  it('on an area with two sentences and no habit is those, and its week at once, with nothing missing', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    openLight(/^Self/);
    const self = sheet('Self');
    expect([...self.querySelectorAll('.hab-words li')].map(item => item.textContent)).toEqual([
      'An hour a day that belongs to nobody.',
      'Follow one thing further than it is useful.',
    ]);
    expect(self).toHaveTextContent('Nothing recorded for Self this week.');
    expect(within(self).getByRole('list', { name: 'The last seven days' })).toBeInTheDocument();
    expect(within(self).queryByRole('checkbox')).toBeNull();
    expect(within(self).queryByRole('button', { name: 'This week' })).toBeNull();
    expect(within(self).getByRole('button', { name: 'Correct or adjust in Direction' })).toBeInTheDocument();
  });

  it('has what the year is for under its name, once, and never offers to count it', () => {
    const model = { ...modelOf(createHabitFixture(ORDINARY)), lightDetail: FIXTURES.intentions.lightDetail };
    render(<NowView model={model} />);
    openLight(/^Health/);
    const health = sheet('Health');
    expect(health.querySelector('.hab-intention')).toHaveTextContent('2027Strong enough to row across the bay in August');
    fireEvent.click(within(health).getByRole('button', { name: 'This week' }));
    expect(within(health).getAllByText(/row across the bay/)).toHaveLength(1);
    // A plain sentence is still where it was.
    expect(within(health).getByText('Move most days, gently.').closest('ul')).toHaveClass('hab-words');
    startAgain();

    // It comes among the sentences too. It is the same one, and it is said once.
    const { intention } = FIXTURES.intentions.lightDetail('self');
    const both = (area: Area) => ({
      ...FIXTURES.intentions.lightDetail(area),
      sentences: [{ goalId: intention!.goalId, text: intention!.text }],
    });
    render(<NowView model={{ ...model, lightDetail: both }} />);
    openLight(/^Self/);
    expect(within(sheet('Self')).getAllByText(/a corner of each week/)).toHaveLength(1);
    expect(sheet('Self').querySelector('.hab-words')).toBeNull();
  });

  it('before the first projection says nothing about the area at all', () => {
    openLayer('sheet:light:health');
    render(<NowView model={modelOf(createHabitFixture(ORDINARY), FIXTURES.waiting.view)} />);
    expect(sheet('Health').textContent).toBe('Health');
  });
});

// ============================================================================
// The circle
// ============================================================================

describe('the circle', () => {
  it('is pressed at once, and nothing reads as done until the write has landed', async () => {
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    const walk = circle('Walk after supper');
    const before = rowOf('Walk after supper').textContent;

    fireEvent.click(walk);
    expect(ring(walk)).toHaveAttribute('data-held', 'true');
    // Felt, and not believed: no word, no number and no state has moved.
    expect(walk).toHaveAccessibleName('Walk after supper, nothing recorded today');
    expect(walk).toHaveAttribute('aria-checked', 'false');
    expect(ring(walk)).toHaveAttribute('data-standing', 'blank');
    expect(rowOf('Walk after supper').textContent).toBe(before);
    expect(port.calls).toEqual([]);
    await settled();
    expect(walk).toHaveAttribute('aria-checked', 'false');

    await port.land();
    expect(port.calls).toEqual([`check walk ${TUESDAY}`]);
    expect(walk).toHaveAccessibleName('Walk after supper, done today');
    expect(walk).toHaveAttribute('aria-checked', 'true');
    expect(ring(walk)).not.toHaveAttribute('data-held');
    expect(rowOf('Walk after supper')).toHaveTextContent('12 days in January · 12 days in a row');
    // And no other row was pressed or moved.
    expect(document.querySelectorAll('[data-held]')).toHaveLength(0);
    expect(circle('Stretch')).toHaveAttribute('aria-checked', 'false');
  });

  it('a second tap takes back the owner’s own tap, by the same rule, and is never “not done”', async () => {
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await port.land();
    aMoment();

    fireEvent.click(circle('Walk after supper'));
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
    expect(ring(circle('Walk after supper'))).toHaveAttribute('data-held', 'true');
    expect(rowOf('Walk after supper')).toHaveTextContent('12 days in January');

    await port.land();
    expect(circle('Walk after supper')).toHaveAccessibleName('Walk after supper, nothing recorded today');
    expect(rowOf('Walk after supper')).toHaveTextContent('11 days in January · 11 days in a row');
    expect(port.calls).toEqual([`check walk ${TUESDAY}`, `uncheck walk ${TUESDAY}`]);
  });

  it('a double tap is one tap, and a tap while it is waiting is none', async () => {
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    const walk = circle('Walk after supper');
    fireEvent.click(walk);
    fireEvent.click(walk);
    // However long the store takes, nothing is queued behind the first.
    aMoment();
    fireEvent.click(walk);
    await port.land();
    await port.land();
    expect(port.calls).toEqual([`check walk ${TUESDAY}`]);
    expect(walk).toHaveAttribute('aria-checked', 'true');

    // The second half of a double tap, arriving after the write has landed.
    startAgain();
    const quick = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(quick)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await settled();
    act(() => vi.advanceTimersByTime(200));
    fireEvent.click(circle('Walk after supper'));
    await settled();
    expect(quick.calls).toEqual([`check walk ${TUESDAY}`]);
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
  });

  it('each answers for itself: two taken at once are two writes', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    fireEvent.click(circle('Stretch'));
    await settled();
    expect(port.calls).toEqual([`check walk ${TUESDAY}`, `check stretch ${TUESDAY}`]);
  });

  it('a write that fails lets it go and says so, and trying again is heard at once', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await port.fail();

    const row = rowOf('Walk after supper');
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'false');
    expect(ring(circle('Walk after supper'))).not.toHaveAttribute('data-held');
    expect(row).toHaveTextContent('11 days in January · 11 days in a row');
    expect(within(row).getByRole('alert')).toHaveTextContent('That was not saved. Nothing has changed; try again.');
    expect(within(rowOf('Stretch')).getByRole('alert')).toHaveTextContent('');
    expect(ripples()).toBe(0);

    fireEvent.click(circle('Walk after supper'));
    expect(within(row).getByRole('alert')).toHaveTextContent('');
    await port.land();
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
    expect(port.calls).toEqual([`check walk ${TUESDAY}`]);
    quiet.mockRestore();
  });

  it('a taking back that fails leaves it done and says so', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = gated(createHabitFixture({ ...ORDINARY, said: [byHand('walk', TUESDAY)] }));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await port.fail();
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
    expect(within(rowOf('Walk after supper')).getByRole('alert')).toHaveTextContent(
      'That was not taken back. Nothing has changed; try again.'
    );
    quiet.mockRestore();
  });

  it('a failure is still there to be read by somebody who had closed the sheet', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    await port.fail();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    openLight(/^Health/);
    expect(rowOf('Walk after supper')).toHaveTextContent('That was not saved.');
    quiet.mockRestore();
  });
});

describe('a day that something else says was done', () => {
  const both = { ...ORDINARY, said: [byHand('walk', TUESDAY), byNote('walk', TUESDAY, '08:14', 'round the harbour and back')] };

  it('stays done when the owner’s own tap is taken back, and says from what', async () => {
    const port = createHabitFixture(both);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    // While the tap stands there is nothing to explain.
    expect(rowOf('Walk after supper')).not.toHaveTextContent('From a note');

    fireEvent.click(circle('Walk after supper'));
    await settled();
    expect(port.calls).toEqual([`uncheck walk ${TUESDAY}`]);
    expect(circle('Walk after supper')).toHaveAccessibleName('Walk after supper, done today');
    expect(rowOf('Walk after supper')).toHaveTextContent('From a note at 08:14');
  });

  it('is corrected there, and the focus goes on to the circle', async () => {
    const port = createHabitFixture({ ...both, said: [both.said[1]] });
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    const wrong = within(rowOf('Walk after supper')).getByRole('button', { name: /^Not right/ });
    expect(wrong).toHaveAccessibleName('Not right. Take “From a note at 08:14” off Walk after supper');
    wrong.focus();
    fireEvent.click(wrong, { detail: 0 });
    await settled();
    expect(port.calls).toEqual([`retract ${both.said[1].id}`]);
    expect(circle('Walk after supper')).toHaveAccessibleName('Walk after supper, nothing recorded today');
    expect(rowOf('Walk after supper')).not.toHaveTextContent('From a note');
    expect(circle('Walk after supper')).toHaveFocus();
  });

  it('is not undone by a tap on its circle: nothing is written, and the line that says why is lit', async () => {
    const port = createHabitFixture({ ...both, said: [both.said[1]] });
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await settled();
    expect(port.calls).toEqual([]);
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
    const line = rowOf('Walk after supper').querySelector('.hab-source');
    expect(line).toHaveAttribute('data-lit', 'true');
    expect(within(rowOf('Walk after supper')).getByRole('button', { name: /^Not right/ })).toHaveFocus();
  });
});

describe('the five statuses', () => {
  it('are told apart by their drawing and by their name, without the colour', () => {
    render(<NowView model={modelOf(createHabitFixture(EVERY_STATE))} />);
    openLight(/^Health/);
    const health = sheet('Health');
    const face = (name: string) => {
      const marked = within(health).queryByRole('checkbox', { name }) ?? within(health).getByRole('img', { name });
      const drawn = ring(marked);
      return {
        standing: drawn.dataset.standing,
        none: drawn.querySelector('.hab-none') !== null,
        bar: drawn.querySelector('.hab-bar') !== null,
        rest: drawn.querySelector('.hab-rest') !== null,
        point: drawn.querySelector('.hab-point') !== null,
      };
    };
    const plain = { none: false, bar: false, rest: false, point: false };
    expect(face('Nothing recorded yet, nothing recorded today')).toEqual({ ...plain, standing: 'blank' });
    expect(face('Checked by hand, done today')).toEqual({ ...plain, standing: 'kept' });
    expect(face('Said not done, not done today')).toEqual({ ...plain, standing: 'against', bar: true });
    expect(face('Not asked on a Tuesday, day off today')).toEqual({ ...plain, standing: 'off', rest: true });
    // A ceiling's are lit for the clear day, with a mark that is not the check, and never for the other.
    expect(face('No buns from the harbour stall, clear today')).toEqual({ ...plain, standing: 'kept', none: true });
    expect(face('Late nights at the bench, it happened today')).toEqual({ ...plain, standing: 'against', none: true, point: true });
  });

  it('are a control only where a tap means something', () => {
    render(<NowView model={modelOf(createHabitFixture(EVERY_STATE))} />);
    openLight(/^Health/);
    const health = sheet('Health');
    // A day off, and something only a step counter can say.
    for (const name of ['Not asked on a Tuesday, day off today', 'Counted somewhere else, done today']) {
      expect(within(health).getByRole('img', { name })).toBeInTheDocument();
      expect(within(health).queryByRole('checkbox', { name })).toBeNull();
    }
  });
});

describe('a habit with no number behind it', () => {
  it('is a row like any other: its circle, its days, its run and its ring on the water', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Build/);
    expect(rowOf('Out with the kite').textContent).toBe('Out with the kite3 days in January · 2 days in a rowOpen its month');
    fireEvent.click(circle('Out with the kite'));
    await settled();
    expect(port.calls).toEqual([`check kite ${TUESDAY}`]);
    expect(circle('Out with the kite')).toHaveAccessibleName('Out with the kite, done today');
    expect(rowOf('Out with the kite')).toHaveTextContent('4 days in January · 3 days in a row');

    openRow('Out with the kite');
    // Nothing on its month sounds like a target, because there is none.
    expect(sheet('Out with the kite').textContent).not.toMatch(/ of |every|at least|at most/i);
    expect(day('Tuesday, 12 January, done')).toBeInTheDocument();
    window.history.back();
    await historySettled();
    fireEvent.keyDown(sheet('Build'), { key: 'Escape' });
    expect(light(/^Build/).querySelectorAll('.now-ripple')).toHaveLength(1);
  });
});

describe('a ceiling', () => {
  const LATE = 'Late nights at the bench';
  /** Beside its number, what has happened would be a sum somebody could finish. */
  const noSum = () => expect(screen.getByRole('dialog').textContent).not.toMatch(/\d+ of \d+|left|remain|allow|limit|over\b/i);

  it('is asked whether today was clear: a tap says so, in words, and the water answers once', async () => {
    const port = gated(createHabitFixture(ORDINARY));
    render(<NowView model={modelOf(port)} />);
    openLight(/^Work/);
    expect(rowOf(LATE)).toHaveTextContent('At most 2 days a week9 clear days in January · 3 days in a row');
    expect(circle(LATE)).toHaveAccessibleDescription('Checked means it was clear');

    fireEvent.click(circle(LATE));
    // No more believed before it is kept than anything else is.
    expect(circle(LATE)).toHaveAccessibleName(`${LATE}, nothing recorded today`);
    await port.land();
    expect(port.calls).toEqual([`miss late ${TUESDAY}`]);
    expect(circle(LATE)).toHaveAccessibleName(`${LATE}, clear today`);
    expect(circle(LATE)).toHaveAttribute('aria-checked', 'true');
    expect(rowOf(LATE)).toHaveTextContent('Clear today10 clear days in January · 4 days in a row');
    noSum();
    fireEvent.keyDown(sheet('Work'), { key: 'Escape' });
    expect(light(/^Work/).querySelectorAll('.now-ripple')).toHaveLength(1);
  });

  it('a second tap takes that back, and never says that it happened', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Work/);
    fireEvent.click(circle(LATE));
    await settled();
    aMoment();
    fireEvent.click(circle(LATE));
    await settled();
    expect(port.calls).toEqual([`miss late ${TUESDAY}`, `uncheck late ${TUESDAY}`]);
    expect(circle(LATE)).toHaveAccessibleName(`${LATE}, nothing recorded today`);
    expect(rowOf(LATE)).toHaveTextContent('9 clear days in January · 3 days in a row');
    fireEvent.keyDown(sheet('Work'), { key: 'Escape' });
    expect(ripples()).toBe(0);
  });

  it('that it happened has a control of its own, a tap deeper: a point, said plainly, and still water', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Work/);
    expect(within(sheet('Work')).queryByRole('button', { name: /it happened/i })).toBeNull();
    openRow(LATE);
    expect(panel()).toHaveTextContent('Tap the circle if it was clear.');
    expect(within(panel()).getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(within(panel()).getByRole('button', { name: 'It happened, Tuesday, 12 January' }));
    await settled();
    expect(port.calls).toEqual([`check late ${TUESDAY}`]);
    expect(panel()).toHaveTextContent('TodayIt happened');
    expect(circle(LATE)).toHaveAttribute('aria-checked', 'false');
    expect(ring(circle(LATE)).querySelector('.hab-point')).not.toBeNull();
    expect(sheet(LATE)).toHaveTextContent('It happened on 2 days in January.');
    noSum();

    // The circle takes the owner's own word back. It does not turn it into the other one.
    aMoment();
    fireEvent.click(circle(LATE));
    await settled();
    expect(port.calls.at(-1)).toBe(`uncheck late ${TUESDAY}`);
    expect(panel()).toHaveTextContent('TodayNothing recorded');

    window.history.back();
    await historySettled();
    fireEvent.keyDown(sheet('Work'), { key: 'Escape' });
    expect(ripples()).toBe(0);
  });

  it('a clear day can still turn out not to have been', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Work/);
    openRow(LATE);
    fireEvent.click(circle(LATE));
    await settled();
    fireEvent.click(within(panel()).getByRole('button', { name: /^It happened/ }));
    await settled();
    expect(port.calls).toEqual([`miss late ${TUESDAY}`, `check late ${TUESDAY}`]);
    expect(panel()).toHaveTextContent('TodayIt happened');
    window.history.back();
    await historySettled();
    fireEvent.keyDown(sheet('Work'), { key: 'Escape' });
    // It was going to answer a clear day, and there is not one now.
    expect(ripples()).toBe(0);
  });

  it('has its clear days lit in its month with the run through them, and a point where it happened', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    openLight(/^Work/);
    openRow(LATE);
    const month = sheet(LATE);
    expect(month).toHaveTextContent('9 clear days in January');
    expect(month).toHaveTextContent('3 days in a row');
    expect(month).toHaveTextContent('It happened on 1 day in January.');
    const clear = day('Tuesday, 5 January, clear');
    expect(clear.querySelector('.hab-light')).toHaveAttribute('data-standing', 'kept');
    expect(clear).toHaveAttribute('data-before', 'true');
    expect(clear).toHaveAttribute('data-after', 'true');
    const once = day('Friday, 8 January, it happened');
    expect(once.querySelector('.hab-point')).not.toBeNull();
    expect(once).not.toHaveAttribute('data-before');
    expect(day('Friday, 1 January, nothing recorded').querySelector('.hab-light')?.childElementCount).toBe(0);
    noSum();
  });

  it('cannot be tapped clear underneath a note that says it happened', async () => {
    const port = createHabitFixture(EVERY_STATE);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    const ferry = 'Quarrels about the ferry';
    fireEvent.click(circle(ferry));
    await settled();
    expect(port.calls).toEqual([]);
    expect(circle(ferry)).toHaveAccessibleName(`${ferry}, it happened today`);
    expect(rowOf(ferry).querySelector('.hab-source')).toHaveAttribute('data-lit', 'true');
    expect(within(rowOf(ferry)).getByRole('button', { name: /^Not right/ })).toHaveFocus();
  });
});

// ============================================================================
// A habit's own month
// ============================================================================

const day = (name: string | RegExp) => within(screen.getByRole('grid')).getByRole('button', { name });
const panel = () => screen.getByRole('dialog').querySelector<HTMLElement>('.hab-day')!;

describe('a habit’s month', () => {
  function openMonth(title: string, options = ORDINARY) {
    const port = createHabitFixture(options);
    const model = modelOf(port);
    render(<NowView model={model} />);
    openLight(/^Health/);
    openRow(title);
    return { port, model };
  }

  it('opens from the row and not from the circle, on a layer of its own, over a sheet that waits', async () => {
    const { port } = openMonth('Walk after supper');
    expect(openLayers()).toEqual(['sheet:light:health', 'sheet:habit:walk']);
    expect(port.calls).toEqual([]);
    // One dialog at a time: the one underneath is inert, and is not one.
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(sheet('Walk after supper')).toHaveTextContent('Health');
    const under = screen.getByText('Harbour swim').closest('.lk-mask');
    expect(under).toHaveAttribute('inert');

    window.history.back();
    await historySettled();
    expect(openLayers()).toEqual(['sheet:light:health']);
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Health' })).toBeInTheDocument());
    expect(under).not.toHaveAttribute('inert');
  });

  it('opens on a month of its own, and a reload and a Back come to that month again', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    act(() => openHabitOn('walk', '2026-12'));
    const december = () => screen.getByRole('grid', { name: 'December 2026' });
    expect(december()).toBeInTheDocument();
    expect(sheet('Walk after supper')).toHaveTextContent('18 days in December');
    // The run is counted in the habit's own days, whichever month is on the page.
    expect(sheet('Walk after supper')).toHaveTextContent('11 days in a row');
    // As far as there is anything to see, and no further.
    expect(screen.getByRole('button', { name: 'Back to November' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^On to/ }));
    expect(screen.getByRole('grid', { name: 'January 2027' })).toBeInTheDocument();

    // A reload: the page is new, and the history is what it was.
    cleanup();
    render(<NowView model={modelOf(port)} />);
    expect(december()).toBeInTheDocument();
    window.history.back();
    await historySettled();
    expect(openLayers()).toEqual([]);
  });

  it('asked for a month that has not come, opens on this one', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    act(() => openHabitOn('swim', '2027-03'));
    expect(screen.getByRole('grid', { name: 'January 2027' })).toBeInTheDocument();
    expect(sheet('Harbour swim')).toHaveTextContent('5 weeks in a row');
  });

  it('is the days done, the run, and a real calendar month', () => {
    openMonth('Walk after supper');
    const month = sheet('Walk after supper');
    expect(month).toHaveTextContent('11 days in January');
    expect(month).toHaveTextContent('11 days in a row');
    expect(within(month).getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();

    const grid = within(month).getByRole('grid', { name: 'January 2027' });
    expect(within(grid).getAllByRole('columnheader').map(head => head.textContent)).toEqual([
      'MMonday', 'TTuesday', 'WWednesday', 'TThursday', 'FFriday', 'SSaturday', 'SSunday',
    ]);
    expect(within(grid).getAllByRole('button')).toHaveLength(12);
    expect(day('Monday, 4 January, done').querySelector('.hab-light')).toHaveAttribute('data-standing', 'kept');
    expect(day('Tuesday, 12 January, nothing recorded')).toHaveAttribute('aria-current', 'date');
  });

  it('says both days and times where they are not the same', () => {
    openMonth('Harbour swim');
    expect(sheet('Harbour swim')).toHaveTextContent('5 days in January, 6 times');
    expect(sheet('Harbour swim')).toHaveTextContent('5 weeks in a row');
  });

  it('a blank day is a date and nothing under it, and a day that has not come cannot be touched', () => {
    openMonth('Harbour swim');
    const blank = day('Friday, 1 January, nothing recorded');
    expect(blank.querySelector('.hab-light')?.childElementCount).toBe(0);
    const grid = screen.getByRole('grid');
    expect(within(grid).queryByRole('button', { name: /13 January/ })).toBeNull();
    const ahead = within(grid).getByRole('gridcell', { name: 'Wednesday, 13 January, not yet' });
    expect(ahead).toHaveAttribute('aria-disabled', 'true');
  });

  it('is laid out under the week the owner has', () => {
    openMonth('Walk after supper', { ...ORDINARY, weekStart: 7 });
    const grid = screen.getByRole('grid');
    expect(within(grid).getAllByRole('columnheader')[0]).toHaveTextContent('Sunday');
    const [, firstWeek] = within(grid).getAllByRole('row');
    // Friday the 1st is the sixth of seven columns.
    expect([...firstWeek.children].findIndex(cell => cell.textContent === '1')).toBe(5);
  });

  it('turns back and on, no further than there is anything to see, and says where it is', () => {
    openMonth('Walk after supper');
    const back = screen.getByRole('button', { name: 'Back to December' });
    const on = () => screen.getByRole('button', { name: /^On to/ });
    expect(on()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(on());
    expect(screen.getByRole('grid', { name: 'January 2027' })).toBeInTheDocument();

    fireEvent.click(back);
    expect(screen.getByRole('grid', { name: 'December 2026' })).toBeInTheDocument();
    expect(sheet('Walk after supper')).toHaveTextContent('18 days in December');
    // The run is the habit's and not the month's.
    expect(sheet('Walk after supper')).toHaveTextContent('11 days in a row');
    expect(within(sheet('Walk after supper')).getByRole('status')).toHaveTextContent('December 2026, 18 days');
    // No day is open until one is opened.
    expect(panel()).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to November' })).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(on());
    expect(screen.getByRole('grid', { name: 'January 2027' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('TodayNothing recorded');
  });

  it('is one Tab stop, and the arrows move about in it and off its edges', async () => {
    openMonth('Walk after supper');
    const stops = () => within(screen.getByRole('grid')).getAllByRole('button').filter(button => button.tabIndex === 0);
    expect(stops()).toEqual([day(/^Tuesday, 12 January/)]);

    const today = day(/^Tuesday, 12 January/);
    today.focus();
    fireEvent.keyDown(today, { key: 'ArrowLeft' });
    expect(day(/^Monday, 11 January/)).toHaveFocus();
    fireEvent.keyDown(day(/^Monday, 11 January/), { key: 'ArrowUp' });
    expect(day(/^Monday, 4 January/)).toHaveFocus();
    expect(stops()).toEqual([day(/^Monday, 4 January/)]);
    // Moving is not opening.
    expect(panel()).toHaveTextContent('Today');

    fireEvent.keyDown(day(/^Monday, 4 January/), { key: 'ArrowUp' });
    expect(day('Monday, 28 December, nothing recorded')).toHaveFocus();
    expect(stops()).toEqual([day(/^Monday, 28 December/)]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(day('Monday, 4 January, done')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'PageUp' });
    expect(day(/^Friday, 4 December/)).toHaveFocus();
  });

  it('keeps the calendar’s keys from the views behind it, and leaves the rest alone', () => {
    openMonth('Walk after supper');
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const today = day(/^Tuesday, 12 January/);
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'PageDown']) fireEvent.keyDown(today, { key });
    expect(behind).not.toHaveBeenCalled();
    fireEvent.keyDown(today, { key: 'Enter' });
    expect(behind).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', behind);
  });
});

describe('one day of it', () => {
  function openDay(title: string, name: string | RegExp, options = ORDINARY) {
    const port = createHabitFixture(options);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    openRow(title);
    fireEvent.click(day(name));
    return port;
  }

  it('shows what it rests on, each with the way to correct it', async () => {
    const port = openDay('Harbour swim', /^Wednesday, 6 January/);
    expect(panel()).toHaveTextContent('Wednesday, 6 JanuaryDone · twice');
    expect(panel()).toHaveTextContent('From a note at 07:50swam before work and again at lunch');
    fireEvent.click(within(panel()).getByRole('button', { name: /^Not right/ }));
    await settled();
    expect(port.calls).toEqual(['retract p:note-swim-2027-01-06:swim:2027-01-06']);
    expect(panel()).toHaveTextContent('Nothing recorded');
  });

  it('can be filled in, and joins the run behind the gap to the one in front of it', async () => {
    const options = { ...EVERY_STATE };
    const port = openDay('Begun again after a gap', /^Sunday, 10 January/, options);
    const month = () => sheet('Begun again after a gap');
    expect(month()).toHaveTextContent('23 days last run, 18 December to 9 January');

    fireEvent.click(circle('Begun again after a gap'));
    await settled();
    // Twenty-four now, and still short of the one unknown day between.
    expect(month()).toHaveTextContent('24 days last run, 18 December to 10 January');
    fireEvent.click(day(/^Monday, 11 January/));
    fireEvent.click(circle('Begun again after a gap'));
    await settled();
    expect(month()).toHaveTextContent('26 days in a row');
    expect(port.calls).toEqual(['check started 2027-01-10', 'check started 2027-01-11']);
  });

  it('is the only place where it can be said that it was not done, and that can be taken back', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    expect(within(sheet('Health')).queryByRole('button', { name: /not done/i })).toBeNull();

    openRow('Walk after supper');
    const not = within(panel()).getByRole('button', { name: 'Not done, Tuesday, 12 January' });
    not.focus();
    fireEvent.click(not, { detail: 0 });
    await settled();
    expect(port.calls).toEqual([`miss walk ${TUESDAY}`]);
    expect(panel()).toHaveTextContent('TodayNot done');
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'false');
    expect(circle('Walk after supper')).toHaveFocus();
    expect(day('Tuesday, 12 January, not done')).toBeInTheDocument();

    fireEvent.click(within(panel()).getByRole('button', { name: /^Take it back/ }));
    await settled();
    expect(port.calls.at(-1)).toBe(`retract m:walk:${TUESDAY}`);
    expect(panel()).toHaveTextContent('TodayNothing recorded');
  });

  it('a tap on a day that was not done says that it was', async () => {
    const port = openDay('Stretch', /^Thursday, 7 January, not done/);
    fireEvent.click(circle('Stretch'));
    await settled();
    expect(port.calls).toEqual(['check stretch 2027-01-07']);
    expect(panel()).toHaveTextContent('Thursday, 7 JanuaryDone');
  });

  it('and a day off can still be one it was done on', async () => {
    const port = openDay('Stretch', /^Saturday, 9 January, day off/);
    expect(panel()).toHaveTextContent('Saturday, 9 JanuaryDay off');
    fireEvent.click(circle('Stretch'));
    await settled();
    expect(port.calls).toEqual(['check stretch 2027-01-09']);
  });

  it('what two quieter marks mean is said only in a month that has one', () => {
    openDay('Stretch', /^Thursday, 7 January/);
    expect(document.querySelector('.hab-key')).toHaveTextContent('not doneday off');
    startAgain();
    openDay('Walk after supper', /^Monday, 11 January/);
    expect(document.querySelector('.hab-key')).toBeNull();
  });
});

it('a habit that is no longer kept says so, and nothing of it is invented', () => {
  openLayer('sheet:habit:gone');
  render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
  const gone = sheet('No longer here');
  expect(within(gone).queryByRole('grid')).toBeNull();
  expect(gone).toHaveTextContent('What was recorded about it is still in your journal.');
});

// ============================================================================
// The lake
// ============================================================================

describe('the light answers', () => {
  const tall = (name: RegExp) => light(name).style.getPropertyValue('--tall');
  const withLevels = (port: HabitFixture): Partial<NowViewModel> => ({
    lights: fixture.view.lights.map(item => {
      const level = port.level(item.area);
      return level.weighted ? atLevel(item, level) : item;
    }),
  });

  it('with one ring, when the lake can be seen again, and once', async () => {
    const port = createHabitFixture(ORDINARY);
    const model = modelOf(port);
    const { rerender } = render(<NowView model={model} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    fireEvent.click(circle('Stretch'));
    await settled();
    expect(ripples(), 'not behind the sheet').toBe(0);

    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    expect(ripples(), 'two things under one sheet are one ring').toBe(1);
    expect(light(/^Health/).querySelector('.now-ripple')).not.toBeNull();
    await historySettled();
    rerender(<NowView model={{ ...model }} />);
    expect(ripples()).toBe(1);
    await waitFor(() => expect(ripples()).toBe(0), { timeout: RIPPLE_MS + 1000 });

    // Opened and closed again, and mounted again: nothing was confirmed.
    openLight(/^Health/);
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    await historySettled();
    expect(ripples()).toBe(0);
    cleanup();
    render(<NowView model={modelOf(port)} />);
    expect(ripples()).toBe(0);
  });

  it('not to the same thing arriving from somewhere else, and not to something taken back', async () => {
    const port = createHabitFixture({ ...ORDINARY, said: [byHand('stretch', TUESDAY)] });
    render(<NowView model={modelOf(port)} />);
    act(() => port.arrive(byHand('walk', TUESDAY)));
    act(() => port.arrive(byNote('swim', TUESDAY, '08:14', 'twenty lengths')));
    expect(ripples()).toBe(0);

    openLight(/^Health/);
    expect(circle('Walk after supper')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(circle('Stretch'));
    await settled();
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    expect(ripples()).toBe(0);
  });

  it('not to a check that was taken back before the sheet was closed', async () => {
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await settled();
    aMoment();
    fireEvent.click(circle('Walk after supper'));
    await settled();
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    expect(ripples()).toBe(0);
  });

  it('with no ring at all when motion is reduced', async () => {
    stillness = true;
    const port = createHabitFixture(ORDINARY);
    render(<NowView model={modelOf(port)} />);
    openLight(/^Health/);
    fireEvent.click(circle('Walk after supper'));
    await settled();
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    expect(ripples()).toBe(0);
    act(() => rippleArea('health'));
    expect(ripples()).toBe(0);
  });

  it('to a receipt the same way: it is a call, and not a state', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    act(() => rippleArea('family', 'a note'));
    expect(light(/^Family/).querySelectorAll('.now-ripple')).toHaveLength(1);
    expect(ripples()).toBe(1);
  });

  it('by settling to its new height as the sheet goes, while its name says so at once', () => {
    const port = createHabitFixture(ORDINARY);
    const model = modelOf(port, withLevels(port));
    const { rerender } = render(<NowView model={model} />);
    const before = tall(/^Health/);
    openLight(/^Health/);
    const now: NowViewModel = {
      ...model.view,
      lights: model.view.lights.map(item =>
        item.area === 'health' ? { ...item, tall: 84, lit: 1, state: 'enough', ariaLabel: 'Health, enough for now' } : item
      ),
    };
    rerender(<NowView model={{ ...model, view: now }} />);
    expect(tall(/^Health, enough for now/)).toBe(before);
    fireEvent.keyDown(sheet('Health'), { key: 'Escape' });
    expect(tall(/^Health, enough for now/)).toBe('84%');
  });

  it('and is the approved drawing wherever there is no level', () => {
    render(<NowView model={modelOf(createHabitFixture(ORDINARY))} />);
    for (const item of within(screen.getByRole('group', { name: 'The five lights' })).getAllByRole('button')) {
      expect(item).not.toHaveAttribute('data-lit');
      expect(item.style.getPropertyValue('--pale')).toBe('');
    }
  });
});

// ============================================================================
// The Field Journal
// ============================================================================

describe('today’s habits, in the journal', () => {
  const paper = () => screen.getByRole('region', { name: 'Field Journal' });
  const head = () => within(paper()).getByRole('button', { name: 'Today’s habits' });

  function openPaper(port: HabitsPort) {
    openLayer('journal');
    render(<NowView model={modelOf(port)} />);
  }

  it('are shut until they are opened, and nobody counts them', () => {
    openPaper(createHabitFixture(ORDINARY));
    expect(head()).toHaveAttribute('aria-expanded', 'false');
    expect(within(paper()).queryByRole('checkbox')).toBeNull();
    fireEvent.click(head());
    const words = [...paper().querySelectorAll('.now-habit')].map(row => row.textContent);
    expect(words).toEqual([
      'Walk after supperHealthOpen its month',
      'Harbour swimHealthOpen its month',
      'StretchHealthOpen its month',
      'Lights out by elevenHealthOpen its month',
      'Answer the lantern ordersWorkOpen its month',
      'Late nights at the benchWork · clear today?Open its month',
      'Breakfast togetherFamilyOpen its monthFrom a note at 08:14Not right',
      'Send the kite drawingsBuildOpen its month',
      'An evening in the workshopBuildOpen its month',
      'Out with the kiteBuildOpen its month',
    ]);
    // Nothing that is not asked today, and no sum.
    expect(paper().textContent).not.toMatch(/long table|\d+ ?(of|\/) ?\d+|%/);
  });

  it('are the same circles, and the light above answers at once', async () => {
    const port = createHabitFixture(ORDINARY);
    openPaper(port);
    fireEvent.click(head());
    fireEvent.click(circle('Walk after supper', paper()));
    await settled();
    expect(port.calls).toEqual([`check walk ${TUESDAY}`]);
    expect(circle('Walk after supper', paper())).toHaveAttribute('aria-checked', 'true');
    expect(light(/^Health/).querySelector('.now-ripple')).not.toBeNull();

    // And the same one in the light's sheet.
    openLight(/^Health/);
    expect(circle('Walk after supper', sheet('Health'))).toHaveAttribute('aria-checked', 'true');
  });

  it('have a ceiling’s clear-day circle among them, which says so in a word', async () => {
    const port = createHabitFixture(ORDINARY);
    openPaper(port);
    fireEvent.click(head());
    fireEvent.click(circle('Late nights at the bench', paper()));
    await settled();
    expect(port.calls).toEqual([`miss late ${TUESDAY}`]);
    expect(circle('Late nights at the bench', paper())).toHaveAccessibleName('Late nights at the bench, clear today');
    expect(circle('Late nights at the bench', paper()).closest('li')).toHaveTextContent('Work · clear');
    expect(light(/^Work/).querySelectorAll('.now-ripple')).toHaveLength(1);
  });

  it('open a habit’s month straight from the paper, and Back is the paper', async () => {
    openPaper(createHabitFixture(ORDINARY));
    fireEvent.click(head());
    fireEvent.click(within(paper()).getByRole('button', { name: /^Harbour swim/ }));
    expect(openLayers()).toEqual(['journal', 'sheet:habit:swim']);
    expect(sheet('Harbour swim')).toBeInTheDocument();
    window.history.back();
    await historySettled();
    expect(openLayers()).toEqual(['journal']);
  });

  it('are put away with the journal', async () => {
    openPaper(createHabitFixture(ORDINARY));
    fireEvent.click(head());
    fireEvent.click(within(paper()).getByRole('button', { name: /return to Lakeside/ }), { detail: 1 });
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 600)));
    expect(document.querySelector('.now-habit')).toBeNull();
  });

  it('are not there when there are none', () => {
    openPaper(createHabitFixture({ today: TUESDAY, goals: [] }));
    expect(within(paper()).queryByRole('button', { name: 'Today’s habits' })).toBeNull();
  });
});

it('a day is never said to be done while it is only waiting to be', async () => {
  const port = gated(createHabitFixture(ORDINARY));
  const seen: string[] = [];
  render(<NowView model={modelOf(port)} />);
  openLight(/^Health/);
  openRow('Walk after supper');
  const watching = new MutationObserver(() => {
    const standing = document.querySelector<HTMLElement>('.hab-day .hab-ring')?.dataset.standing;
    if (standing !== undefined) seen.push(standing);
  });
  watching.observe(document.body, { subtree: true, childList: true, attributes: true });
  fireEvent.click(circle('Walk after supper'));
  await settled();
  expect(panel()).toHaveTextContent('Nothing recorded');
  expect(day(/^Tuesday, 12 January/)).toHaveAccessibleName('Tuesday, 12 January, nothing recorded');
  expect(seen.filter(standing => standing !== 'blank')).toEqual([]);
  await port.land();
  watching.disconnect();
  expect(panel()).toHaveTextContent('TodayDone');
  expect(day(/^Tuesday, 12 January/)).toHaveAccessibleName('Tuesday, 12 January, done');
});
