/**
 * Now, as something that is given a model and draws it.
 *
 * Every string on screen should be one the model supplied, every control
 * should ask the model's commands for exactly one thing, and neither position
 * should say what the other is saying at the same time.
 */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openLayer, openLayers, resetLayersForTest } from '../lib/layers';
import { FIXTURES } from './dev/fixtures';
import type { Fixture } from './dev/fixtures';
import { NowView } from './NowView';
import { NO_HABITS } from './viewModel';
import type { NowCommands, NowModel, NowViewModel } from './viewModel';

function commandSpies() {
  return {
    act: vi.fn(),
    undo: vi.fn(),
    choose: vi.fn(),
    goDirection: vi.fn(),
    goRead: vi.fn(),
    goYear: vi.fn(),
    capture: vi.fn(),
  } satisfies NowCommands;
}

function modelOf(fixture: Fixture, view: Partial<NowViewModel> = {}, commands: NowCommands = commandSpies()): NowModel {
  return {
    view: { ...fixture.view, ...view },
    commands,
    lightDetail: fixture.lightDetail,
    explain: () => fixture.explain,
    habits: NO_HABITS,
  };
}

const frame = () => screen.getByRole('main', { name: 'Now' });
const travel = () => frame().style.getPropertyValue('--travel');
const paper = () => screen.getByRole('region', { name: 'Field Journal', hidden: true });
const pill = (model: NowModel) => screen.getByRole('button', { name: model.view.pill.ariaLabel });
const status = () => screen.getByRole('status');

/** The browser reports a Back on a later task. */
const historySettled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 60)));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
  // The position changes at once: what is asked here is what, not how fast.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  resetLayersForTest();
});

describe('what it says', () => {
  it('is the model’s own words, in the sky and on the paper', () => {
    const model = modelOf(FIXTURES.reference);
    render(<NowView model={model} />);

    const headings = screen.getAllByRole('heading', { level: 1, hidden: true });
    expect(headings).toHaveLength(2);
    expect(headings[0]).toHaveTextContent('Project sign-off');
    expect(headings[1]).toHaveTextContent('Project sign-off');
    // Two of them in the tree, and only ever one that is not inert.
    expect(headings.filter(heading => heading.closest('[inert]') === null)).toHaveLength(1);
    expect(screen.getAllByText('Tuesday, 12 January')).toHaveLength(2);
    expect(pill(model)).toHaveTextContent('16:00Gym · in 1h 45m');
  });

  it('is five lights, always, in the model’s order, with its colours and heights', () => {
    const { rerender } = render(<NowView model={modelOf(FIXTURES.reference)} />);
    const strip = screen.getByRole('group', { name: 'The five lights' });
    const lights = within(strip).getAllByRole('button');
    expect(lights.map(light => light.textContent)).toEqual(['Health', 'Work', 'Family', 'Build', 'Self']);
    expect(lights.map(light => light.style.getPropertyValue('--tall'))).toEqual(['56%', '84%', '69%', '74%', '42%']);
    expect(lights[4].style.getPropertyValue('--beam')).toBe('#D9433E');
    expect(lights[0]).toHaveAccessibleName('Health, some evidence this week');

    rerender(<NowView model={modelOf(FIXTURES.neutral)} />);
    expect(within(strip).getAllByRole('button')).toHaveLength(5);
  });

  it('with no anchor, still has the control that opens the day', () => {
    const model = modelOf(FIXTURES.neutral);
    render(<NowView model={model} />);
    expect(pill(model)).toHaveTextContent(/^Today$/);
    fireEvent.click(pill(model));
    expect(openLayers()).toEqual(['journal']);
  });

  it('before the first projection, is the scene and its controls and no words', () => {
    render(<NowView model={modelOf(FIXTURES.waiting)} />);
    expect(screen.queryAllByRole('heading', { level: 1, hidden: true })).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Meridian, open Direction' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Today, open Field Journal' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Read at the cabin' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Today. Expand Field Journal' })).toHaveTextContent('');
    expect(within(screen.getByRole('group', { name: 'The five lights' })).getAllByRole('button')).toHaveLength(5);
    expect(status()).toHaveTextContent('');
  });
});

describe('the journal', () => {
  it('lists what follows, marks what is next, and says how long until it', () => {
    render(<NowView model={modelOf(FIXTURES.reference)} />);
    const rows = within(paper()).getAllByRole('listitem', { hidden: true });
    expect(rows.map(row => row.textContent)).toEqual(['16:00GymIn 1h 45m', '17:30Team call', '19:00Home']);
    expect(rows.map(row => row.dataset.next)).toEqual(['true', undefined, undefined]);
  });

  it('opens a shortened title and does nothing else', () => {
    const commands = commandSpies();
    render(<NowView model={modelOf(FIXTURES.long, {}, commands)} />);
    const rows = within(paper()).getAllByRole('listitem', { hidden: true });
    expect(rows).toHaveLength(8);

    const shortened = within(rows[0]).getByRole('button', { hidden: true });
    expect(shortened).toHaveAttribute('aria-expanded', 'false');
    expect(rows[0]).not.toHaveTextContent('ferry timetable');
    fireEvent.click(shortened);
    expect(shortened).toHaveAttribute('aria-expanded', 'true');
    expect(rows[0]).toHaveTextContent('Harbour society planning, spring lanterns and the ferry timetable');
    // A row whose title is whole has nothing to open.
    expect(within(rows[1]).queryByRole('button', { hidden: true })).toBeNull();
    for (const command of Object.values(commands)) expect(command).not.toHaveBeenCalled();
  });

  it('keeps all-day things out of the countdown and says what the calendar is worth', () => {
    render(<NowView model={modelOf(FIXTURES.long)} />);
    expect(within(paper()).getByText('All day · Visitors staying · Library books due')).toBeInTheDocument();
    expect(within(paper()).getByText('calendar last synced 3 hours ago')).toBeInTheDocument();
  });

  it('claims an empty rest of the day only when the calendar can be trusted', () => {
    const { rerender } = render(<NowView model={modelOf(FIXTURES.neutral)} />);
    expect(within(paper()).getByText('calendar not connected')).toBeInTheDocument();
    expect(within(paper()).queryByText('Nothing else scheduled.')).toBeNull();
    rerender(<NowView model={modelOf(FIXTURES.neutral, { calendarNote: null })} />);
    expect(within(paper()).getByText('Nothing else scheduled.')).toBeInTheDocument();
  });

  it('offers the one action there is, and none when there is none', () => {
    const commands = commandSpies();
    const { rerender } = render(<NowView model={modelOf(FIXTURES.reference, {}, commands)} />);
    fireEvent.click(within(paper()).getByRole('button', { name: 'Mark Project sign-off done', hidden: true }));
    expect(commands.act).toHaveBeenCalledTimes(1);

    rerender(<NowView model={modelOf(FIXTURES.done, {}, commands)} />);
    fireEvent.click(within(paper()).getByRole('button', { name: 'Undo Project sign-off', hidden: true }));
    expect(commands.act).toHaveBeenCalledTimes(2);

    rerender(<NowView model={modelOf(FIXTURES.neutral, {}, commands)} />);
    expect(document.querySelector('.now-act')).toBeNull();
  });

  it('keeps the way back from the last thing done when the next has taken the sky', () => {
    const commands = commandSpies();
    const { rerender } = render(<NowView model={modelOf(FIXTURES.second, {}, commands)} />);
    const back = screen.getByRole('button', { name: 'Undo Seed list', hidden: true });
    // On the paper, never on the lake, and beside a check that is for something else.
    expect(paper()).toContainElement(back);
    expect(screen.getAllByText('Undo Seed list')).toHaveLength(1);
    const check = within(paper()).getByRole('button', { name: 'Mark Harbour survey done', hidden: true });

    fireEvent.click(back, { detail: 1 });
    expect(commands.undo).toHaveBeenCalledTimes(1);
    expect(commands.act).not.toHaveBeenCalled();
    expect(check).not.toHaveFocus();
    // By key, focus goes to the check: the line it was on is about to go.
    fireEvent.click(back, { detail: 0 });
    expect(check).toHaveFocus();

    rerender(<NowView model={modelOf(FIXTURES.reference, {}, commands)} />);
    expect(screen.queryByRole('button', { name: /Undo/, hidden: true })).toBeNull();
  });

  it('puts a conflict as one short choice', () => {
    const commands = commandSpies();
    render(<NowView model={modelOf(FIXTURES.conflict, {}, commands)} />);
    const choice = within(paper()).getByRole('group', { name: 'Two things at 17:00', hidden: true });
    const options = within(choice).getAllByRole('button', { hidden: true });
    expect(options.map(option => option.textContent)).toEqual([
      'Project sign-off',
      'Collect the kite before the shop shuts',
    ]);
    fireEvent.click(options[1]);
    expect(commands.choose).toHaveBeenCalledExactlyOnceWith('tower:kite');
  });
});

describe('the two positions', () => {
  it('are a layer: one history entry, and Back is the way out', async () => {
    const model = modelOf(FIXTURES.reference);
    render(<NowView model={model} />);
    const before = window.history.length;
    expect(travel()).toBe('0');
    expect(paper()).toHaveAttribute('inert');

    fireEvent.click(pill(model));
    expect(travel()).toBe('1');
    expect(window.history.length).toBe(before + 1);
    expect(paper()).not.toHaveAttribute('inert');
    for (const opener of ['Today, open Field Journal', model.view.pill.ariaLabel]) {
      const button = screen.getByRole('button', { name: opener, hidden: true });
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(button).toHaveAttribute('aria-controls', paper().id);
      expect(button.closest('[inert]')).not.toBeNull();
    }

    window.history.back();
    await historySettled();
    expect(travel()).toBe('0');
    expect(paper()).toHaveAttribute('inert');
  });

  it('do not travel a second time after the browser’s own swipe Back', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    openLayer('journal');
    render(<NowView model={modelOf(FIXTURES.reference)} />);
    const seen: string[] = [];
    const watching = new MutationObserver(() => seen.push(travel()));
    watching.observe(frame(), { attributes: true, attributeFilter: ['style'] });

    // What Safari does with an edge swipe: the entry goes, and it says it has
    // already shown the going.
    window.history.replaceState(null, '', '/');
    const swiped = new PopStateEvent('popstate');
    Object.defineProperty(swiped, 'hasUAVisualTransition', { value: true });
    act(() => {
      window.dispatchEvent(swiped);
    });
    expect(travel()).toBe('0');
    await historySettled();
    watching.disconnect();
    expect(seen.filter(value => value !== '0' && value !== '1')).toEqual([]);
  });

  it('come back as they were left: mounted open, it is painted open', () => {
    openLayer('journal');
    render(<NowView model={modelOf(FIXTURES.reference)} />);
    expect(travel()).toBe('1');
    expect(paper()).not.toHaveAttribute('inert');
  });

  it('keep one painting, and the same one', () => {
    const model = modelOf(FIXTURES.reference);
    render(<NowView model={model} />);
    const painting = document.querySelector('.now-backdrop');
    fireEvent.click(pill(model));
    expect(document.querySelectorAll('.now-backdrop')).toHaveLength(1);
    expect(document.querySelector('.now-backdrop')).toBe(painting);
  });

  it('take a key’s focus with them, and give it back to whatever was pressed', async () => {
    render(<NowView model={modelOf(FIXTURES.reference)} />);
    const today = screen.getByRole('button', { name: 'Today, open Field Journal' });
    today.focus();
    fireEvent.keyDown(today, { key: 'Enter' });
    fireEvent.click(today, { detail: 0 });
    const fold = within(paper()).getByRole('button', { name: /return to Lakeside/ });
    expect(fold).toHaveFocus();

    fireEvent.keyDown(fold, { key: 'Enter' });
    fireEvent.click(fold, { detail: 0 });
    await historySettled();
    expect(today).toHaveFocus();
  });

  it('leave focus alone when it was a finger', () => {
    const model = modelOf(FIXTURES.reference);
    render(<NowView model={model} />);
    fireEvent.pointerDown(pill(model));
    fireEvent.click(pill(model), { detail: 1 });
    expect(within(paper()).getByRole('button', { name: /return to Lakeside/ })).not.toHaveFocus();
  });
});

describe('what is said aloud', () => {
  it('is a new heading, once, and never a countdown', () => {
    const { rerender } = render(<NowView model={modelOf(FIXTURES.waiting)} />);
    rerender(<NowView model={modelOf(FIXTURES.reference)} />);
    expect(status(), 'the first words are read, not announced').toHaveTextContent('');

    rerender(<NowView model={modelOf(FIXTURES.done)} />);
    expect(status()).toHaveTextContent(/^Open until 16:00\. Project sorted/);

    rerender(<NowView model={modelOf(FIXTURES.done, { caption: 'Project sorted · Gym in 1h 44m' })} />);
    expect(status()).not.toHaveTextContent('1h 44m');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
  });
});

describe('where its controls go', () => {
  it('the mark, the cabin, the dock and both microphones', () => {
    const commands = commandSpies();
    render(<NowView model={modelOf(FIXTURES.reference, {}, commands)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Meridian, open Direction' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read at the cabin' }));
    for (const microphone of screen.getAllByRole('button', { name: 'Pulse, capture a note', hidden: true }))
      fireEvent.click(microphone);
    const dock = within(paper()).getByRole('navigation', { name: 'Meridian', hidden: true });
    for (const name of ['Direction', 'Read', 'Year'])
      fireEvent.click(within(dock).getByRole('button', { name, hidden: true }));
    expect(commands.goDirection).toHaveBeenCalledTimes(2);
    expect(commands.goRead).toHaveBeenCalledTimes(2);
    expect(commands.goYear).toHaveBeenCalledTimes(1);
    expect(commands.capture).toHaveBeenCalledTimes(2);
    expect(within(dock).getByRole('button', { name: 'Now', hidden: true })).toHaveAttribute('aria-current', 'page');
  });
});

describe('one tap deeper', () => {
  it('why now: the reason, how firm it is, what it rests on, and what is in effect', async () => {
    const commands = commandSpies();
    render(<NowView model={modelOf(FIXTURES.reference, {}, commands)} />);
    fireEvent.click(screen.getByRole('button', { name: /Project sign-off.*Why now\?/ }));
    const sheet = screen.getByRole('dialog', { name: 'Project sign-off' });
    expect(frame()).toContainElement(sheet);
    expect(sheet).toHaveTextContent('Project sign-off is due by 17:00 and fits before Gym at 16:00.');
    expect(sheet).toHaveTextContent('This rests on something confirmed.');
    expect(sheet).toHaveTextContent('Draft ready, team briefedMon 11 Jan · reported');
    expect(sheet).toHaveTextContent('Evening studythrough Fri 29 Jan · set in Direction');
    expect(sheet).toHaveTextContent('Visitors stayingfrom a Pulse');

    fireEvent.click(within(sheet).getByRole('button', { name: 'Open Direction' }));
    expect(commands.goDirection).toHaveBeenCalledTimes(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Mark Project sign-off done' }));
    expect(commands.act).toHaveBeenCalledTimes(1);
    await historySettled();
    expect(openLayers()).toEqual([]);
  });

  it('a light: the week as rings, 28 days when asked, and the ways on', () => {
    const commands = commandSpies();
    render(<NowView model={modelOf(FIXTURES.reference, {}, commands)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Health, some evidence this week' }));
    expect(openLayers()).toEqual(['sheet:light:health']);
    // Named by the area: with habits in it, it is a place the owner goes to do
    // something, and "some evidence this week" is no name for one. The state is
    // still said, under the name, in the same words as the light's own.
    const sheet = screen.getByRole('dialog', { name: 'Health' });
    expect(sheet).toHaveTextContent('TodayHealthSome evidence this week');
    const week = within(sheet).getByRole('list', { name: 'The last seven days' });
    expect(within(week).getAllByRole('listitem').map(day => day.textContent)).toEqual([
      'WWed 6 Jan, something recorded',
      'TThu 7 Jan, nothing recorded',
      'FFri 8 Jan, nothing recorded',
      'SSat 9 Jan, something recorded',
      'SSun 10 Jan, nothing recorded',
      'MMon 11 Jan, nothing recorded',
      'TTue 12 Jan, planned',
    ]);

    expect(within(sheet).queryByRole('list', { name: 'The last 28 days' })).toBeNull();
    expect(sheet).not.toHaveTextContent('Two days this week');
    fireEvent.click(within(sheet).getByRole('button', { name: '28 days' }));
    expect(within(within(sheet).getByRole('list', { name: 'The last 28 days' })).getAllByRole('listitem')).toHaveLength(28);
    expect(sheet).toHaveTextContent('Two days this week, three in each of the two weeks before.');

    fireEvent.click(within(sheet).getByRole('button', { name: 'Open Year' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Correct or adjust in Direction' }));
    expect(commands.goYear).toHaveBeenCalledTimes(1);
    expect(commands.goDirection).toHaveBeenCalledTimes(1);
  });

  it('with nothing behind it, says only what the scene already knew', () => {
    render(<NowView model={modelOf(FIXTURES.neutral)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Work, nothing recorded yet' }));
    const sheet = screen.getByRole('dialog', { name: 'Work' });
    expect(sheet).toHaveTextContent('Nothing recorded yet');
    expect(within(sheet).queryAllByRole('list')).toHaveLength(0);
    expect(within(sheet).getAllByRole('button').map(button => button.textContent)).toEqual([
      '',
      'Correct or adjust in Direction',
      'Open Year',
    ]);
  });

  it('a failed backup is a small way in, in either position, and otherwise is not there', () => {
    const model = modelOf(FIXTURES['backup-failing']);
    const { rerender } = render(<NowView model={modelOf(FIXTURES.reference)} />);
    expect(screen.queryByRole('button', { name: 'Not everything is backed up' })).toBeNull();
    rerender(<NowView model={model} />);
    const way = screen.getByRole('button', { name: 'Not everything is backed up' });
    expect(way.closest('[inert]')).toBeNull();
    fireEvent.click(pill(model));
    expect(way.closest('[inert]')).toBeNull();
    fireEvent.click(way);
    expect(openLayers()).toEqual(['journal', 'sheet:backup']);
    expect(frame()).toContainElement(screen.getByRole('dialog', { name: 'Not everything is backed up' }));
  });

  it('a sheet handed to the scene as a child draws inside it', () => {
    render(
      <NowView model={modelOf(FIXTURES.reference)}>
        <div data-testid="handed in" />
      </NowView>
    );
    expect(frame()).toContainElement(screen.getByTestId('handed in'));
  });
});
