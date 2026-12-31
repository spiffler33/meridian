/**
 * The settings file.
 *
 * The consent row of the acceptance table lives here: a file is shown before it
 * is believed, only what would change is shown, cancelling has written nothing,
 * it stays on this device unless the owner says otherwise, a file that is
 * refused says why in the gateway's own words, and an import can be taken back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { button, fill, forgetLayers, sheetGone, showDirection, tap, turn, wordsOf } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

beforeEach(() => forgetLayers());
afterEach(() => {
  cleanup();
  forgetLayers();
  vi.restoreAllMocks();
});

/** Fictional from end to end. */
const FILE = {
  format: 'meridian-settings',
  version: 1,
  labels: { build: 'Workshop', health: 'Health' },
  openContextFadeDays: 10,
  goals: [{ area: 'self', kind: 'limit', text: 'Screens after supper', limit: { max: 1, per: 'day' } }],
  contexts: [{ label: 'Kite festival', startDay: '2027-02-06', endDay: '2027-02-08', areas: ['family'] }],
  lanternToken: 'not-a-setting',
};

const TEXT = JSON.stringify(FILE);

function sheet() {
  return within(screen.getByRole('dialog', { name: 'Import settings' }));
}

function section() {
  return within(screen.getByRole('region', { name: 'Settings file' }));
}

async function openImport(): Promise<void> {
  await tap(button('Import settings'));
}

async function preview(text: string): Promise<void> {
  fill(sheet().getByLabelText('Or paste its text'), text);
  await tap(sheet().getByRole('button', { name: 'Preview' }));
}

describe('the preview', () => {
  it('lists only what would change, and separately what it does not read', async () => {
    await showDirection(SEEDS.empty);
    await openImport();
    await preview(TEXT);

    const [changes, ignored] = sheet().getAllByRole('list');
    expect(within(changes).getAllByRole('listitem').map(wordsOf)).toEqual([
      // `health` is in the file and says what is already true, so it is not here.
      'Area name, BuildBuild →  becomes Workshop',
      'Open-ended contexts fade after7 days →  becomes 10 days',
      'Goal, Selfnot set →  becomes Screens after supper (at most once a day)',
      'Contextnot set →  becomes Kite festival, 6 February through 8 February',
    ]);
    expect(within(ignored).getAllByRole('listitem').map(item => item.textContent)).toEqual(['lanternToken']);
    expect(document.body).not.toHaveTextContent('not-a-setting');
  });

  it('writes nothing when it is cancelled', async () => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    const before = await now();
    await openImport();
    await preview(TEXT);

    await tap(sheet().getByRole('button', { name: 'Cancel' }));
    await sheetGone();

    expect(gateway.fake.writes()).toEqual([]);
    expect(await now()).toEqual(before);
  });

  it('offers nothing to apply when the file says nothing new', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openImport();
    await preview(JSON.stringify({ format: 'meridian-settings', version: 1, openContextFadeDays: 7 }));

    expect(sheet().getByText('Nothing in this file would change anything.')).toBeInTheDocument();
    expect(sheet().queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(sheet().queryByRole('radio')).toBeNull();
    // The sheet's own close button, and the words at the end of what there is to read.
    expect(sheet().getAllByRole('button', { name: 'Close' })).toHaveLength(2);
    expect(gateway.fake.writes()).toEqual([]);
  });

  it.each([
    ['text that is not a file', 'hello', 'This is not a Meridian settings file.'],
    ['another version', '{"format":"meridian-settings","version":9}', 'This settings file is version 9. This build reads version 1.'],
  ])('refuses %s in the gateway’s own words, and writes nothing', async (_, text, error) => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openImport();
    await preview(text);

    const field = sheet().getByLabelText('Or paste its text');
    expect(field).toHaveAccessibleDescription(error);
    expect(field).toHaveValue(text);
    expect(sheet().queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('asks for something to read before trying to read it', async () => {
    await showDirection(SEEDS.empty);
    await openImport();
    await tap(sheet().getByRole('button', { name: 'Preview' }));

    expect(sheet().getByLabelText('Or paste its text')).toHaveAccessibleDescription(
      'Choose a file, or paste its text first.'
    );
  });
});

describe('a file', () => {
  it('is read as soon as it is chosen', async () => {
    await showDirection(SEEDS.empty);
    await openImport();
    const input = sheet().getByLabelText('Choose a file');
    expect(input).toHaveAttribute('accept', '.json,application/json');

    fireEvent.change(input, { target: { files: [new File([TEXT], 'fictional.json', { type: 'application/json' })] } });
    await waitFor(() => expect(sheet().getByText('Area name, Build')).toBeInTheDocument(), { timeout: 10_000 });
  });

  it('is not opened at all when it is far too large to be one', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    const look = vi.spyOn(gateway, 'previewImport');
    await openImport();

    const file = new File(['x'], 'film.json');
    Object.defineProperty(file, 'size', { value: 40_000_000 });
    fireEvent.change(sheet().getByLabelText('Choose a file'), { target: { files: [file] } });
    await turn();

    expect(sheet().getByRole('alert')).toHaveTextContent('That file is too large to be a settings file. Nothing was read.');
    expect(look).not.toHaveBeenCalled();
  });
});

describe('applying it', () => {
  it('stays on this device unless told otherwise, and can be taken back exactly', async () => {
    const { gateway, now } = await showDirection(SEEDS.populated);
    const before = await now();
    await openImport();
    await preview(TEXT);

    expect(sheet().getByLabelText('This device only')).toBeChecked();
    expect(sheet().getByText('Nothing is written to your journal.')).toBeInTheDocument();
    await tap(sheet().getByRole('button', { name: 'Apply' }));
    await sheetGone();

    const { profile } = await now();
    expect(profile.preferences.labels.build).toBe('Workshop');
    expect(profile.goals.find(goal => goal.text === 'Screens after supper')?.scope).toBe('device');
    expect(section().getByRole('status')).toHaveTextContent('Imported, on this device only.');

    await tap(button('Undo the import'));

    expect((await now()).profile).toEqual(before.profile);
    expect(section().getByRole('status')).toHaveTextContent('The import is undone. Anything you changed after it stays as you left it.');
    expect(screen.queryByRole('button', { name: 'Undo the import' })).toBeNull();
    expect(gateway.fake.writes()).toEqual(['applyImport', 'undoImport']);
  });

  it('goes to the journal when that is what was chosen', async () => {
    const { now } = await showDirection(SEEDS.empty);
    await openImport();
    await preview(TEXT);
    await tap(sheet().getByLabelText('My journal, on all my devices'));
    await tap(sheet().getByRole('button', { name: 'Apply' }));
    await sheetGone();

    expect((await now()).profile.contexts[0]).toMatchObject({ label: 'Kite festival', scope: 'journal' });
    expect(section().getByRole('status')).toHaveTextContent('Imported, into your journal.');
  });

  it('shows what it would do now when something moved since the preview, and applies that', async () => {
    const { gateway, now } = await showDirection(SEEDS.empty);
    await openImport();
    await preview(TEXT);

    // Another surface makes one of the changes first.
    await act(() => gateway.rename('build', 'Workshop'));
    await turn();
    await tap(sheet().getByRole('button', { name: 'Apply' }));

    expect(sheet().getByRole('alert')).toHaveTextContent(
      'It was not applied, and nothing has changed. This is what it would do now.'
    );
    expect(sheet().queryByText('Area name, Build')).toBeNull();
    expect((await now()).profile.goals).toEqual([]);

    await tap(sheet().getByRole('button', { name: 'Apply' }));
    await sheetGone();
    expect((await now()).profile.goals).toHaveLength(1);
  });

  it('says so when an import can no longer be undone', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openImport();
    await preview(TEXT);
    await tap(sheet().getByRole('button', { name: 'Apply' }));
    await sheetGone();
    vi.spyOn(gateway, 'undoImport').mockResolvedValueOnce(false);

    await tap(button('Undo the import'));

    expect(section().getByRole('alert')).toHaveTextContent(
      'That import can no longer be undone: something it touched has changed since.'
    );
  });
});

describe('the sheet', () => {
  it('closes on Back, having written nothing', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await openImport();
    expect(window.history.state).toEqual({ layers: ['sheet:direction:import'] });

    window.history.back();
    await sheetGone();

    expect(gateway.fake.writes()).toEqual([]);
  });

  it('closes on Escape', async () => {
    await showDirection(SEEDS.empty);
    await openImport();
    fireEvent.keyDown(sheet().getByLabelText('Or paste its text'), { key: 'Escape' });
    await sheetGone();
  });

  it('comes back at its first step after a reload, never at an empty one', async () => {
    forgetLayers(['sheet:direction:import']);
    await showDirection(SEEDS.empty);

    expect(sheet().getByLabelText('Or paste its text')).toBeInTheDocument();
    await tap(sheet().getByRole('button', { name: 'Cancel' }));
    await sheetGone();
  });
});

describe('export', () => {
  it('hands the gateway’s file to the browser under a dated name, and lets go of it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
    const made: Blob[] = [];
    const create = vi.fn((blob: Blob) => {
      made.push(blob);
      return 'blob:fictional';
    });
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(`${this.href} as ${this.download}`);
    });
    const { gateway } = await showDirection(SEEDS.populated);

    await tap(button('Export settings'));

    expect(names).toEqual(['blob:fictional as meridian-settings-2027-01-12.json']);
    expect(await made[0].text()).toBe(await gateway.exportSettings());
    expect(section().getByRole('status')).toHaveTextContent(
      'Handed to the browser as meridian-settings-2027-01-12.json.'
    );
    expect(document.querySelector('a[download]')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(revoke).toHaveBeenCalledWith('blob:fictional');
    vi.useRealTimers();
  });

  it('says that no secret is in it, and says so when it cannot be made', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    expect(section().getByText(/It never holds a token, a key or any other secret\.$/)).toBeInTheDocument();
    gateway.fake.failNext('exportSettings');

    await tap(button('Export settings'));

    expect(section().getByRole('alert')).toHaveTextContent('The file could not be made. Try again.');
  });
});
