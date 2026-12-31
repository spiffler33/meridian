/**
 * The manual hand-off.
 *
 * Out: what is shared is exactly what was shown and left in, word for word, and
 * the outcome claimed is the one the platform reported. In: nothing is taken
 * without a tick, and a duplicate, a stale, an expired, an echoed or an
 * unreadable item has no tick to give.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';

import { SEEDS } from './dev/seeds';
import { button, fill, forgetLayers, sheetGone, showDirection, tap, turn } from './testing';

vi.mock('../../components/BackupStatus', () => ({ BackupStatus: () => <span>backup line</span> }));

beforeEach(() => forgetLayers());
afterEach(() => {
  cleanup();
  forgetLayers();
});

function section() {
  return within(screen.getByRole('region', { name: 'Assistant' }));
}

function sheet(name: string) {
  return within(screen.getByRole('dialog', { name }));
}

const lines = () =>
  sheet('Share a summary')
    .getAllByRole('checkbox')
    .map(box => box.closest('label')?.textContent);

describe('on a build without an exchange', () => {
  it('is one plain sentence and no dead button', async () => {
    await showDirection({ ...SEEDS.populated, exchangeReady: false });

    expect(section().getByText('The exchange with an assistant is not set up on this build.')).toBeInTheDocument();
    expect(section().queryByRole('button')).toBeNull();
  });
});

describe('sharing a summary', () => {
  it('shows every line that would go, and shares exactly the ones left in, with the question last', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    await tap(button('Share a summary'));

    expect(lines()).toEqual([
      'Tuesday 12 January 2027, Asia/Singapore',
      'Direction: Project sign-off',
      'A quieter January, from 5 January, open-ended',
      'Health: some evidence this week',
      'Work: enough for now',
      'Family: some evidence this week',
      'Making: needs attention',
      'Self: nothing recorded yet',
      'The calendar is not included, so this does not say what is free.',
    ]);
    const dialog = sheet('Share a summary');
    for (const text of ['A quieter January, from 5 January, open-ended', 'Making: needs attention', 'Self: nothing recorded yet']) {
      await tap(dialog.getByLabelText(text));
    }
    // One of them goes back in.
    await tap(dialog.getByLabelText('Self: nothing recorded yet'));
    fill(dialog.getByLabelText('A question to go with it'), ' What can wait? ');
    await tap(dialog.getByRole('button', { name: 'Share' }));

    expect(gateway.fake.shared()).toEqual([
      [
        'Tuesday 12 January 2027, Asia/Singapore',
        'Direction: Project sign-off',
        'Health: some evidence this week',
        'Work: enough for now',
        'Family: some evidence this week',
        'Self: nothing recorded yet',
        'The calendar is not included, so this does not say what is free.',
        '',
        'What can wait?',
      ].join('\n'),
    ]);
  });

  it('asks the platform inside the tap itself, because a share sheet will not open without one', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    const share = vi.spyOn(gateway, 'shareHandoff');
    await tap(button('Share a summary'));

    fireEvent.click(sheet('Share a summary').getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
    // A second tap while the platform is still answering is the same tap.
    fireEvent.click(sheet('Share a summary').getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
    await turn();
  });

  it.each([
    ['shared', 'Shared.'],
    ['copied', 'Copied. Paste it wherever you like.'],
    ['cancelled', 'Cancelled. Nothing was shared.'],
  ] as const)('reports %s as what it is', async (outcome, words) => {
    const { gateway } = await showDirection({ ...SEEDS.populated, shareOutcome: outcome });
    await tap(button('Share a summary'));
    await tap(sheet('Share a summary').getByRole('button', { name: 'Share' }));

    expect(sheet('Share a summary').getByRole('status')).toHaveTextContent(words);
    expect(gateway.fake.shared()).toHaveLength(outcome === 'cancelled' ? 0 : 1);
    expect(document.body.textContent?.toLowerCase()).not.toMatch(/\bsent\b/);
  });

  it.each([
    ['the platform says it failed', false],
    ['the gateway itself does', true],
  ])('puts the text in reach when %s', async (_, refused) => {
    const { gateway } = await showDirection({ ...SEEDS.populated, shareOutcome: 'failed' });
    if (refused) gateway.fake.failNext('shareHandoff');
    await tap(button('Share a summary'));
    await tap(sheet('Share a summary').getByRole('button', { name: 'Share' }));

    const dialog = sheet('Share a summary');
    expect(dialog.getByRole('alert')).toHaveTextContent('It could not be shared. The text is below, to copy by hand.');
    expect((dialog.getByLabelText('The text') as HTMLTextAreaElement).value).toContain('Direction: Project sign-off');
  });

  it('covers the week on request, and keeps a question already typed', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    await tap(button('Share a summary'));
    fill(sheet('Share a summary').getByLabelText('A question to go with it'), 'What can wait?');
    await tap(sheet('Share a summary').getByLabelText('This week'));

    expect(lines()[0]).toBe('The week of Monday 11 January 2027, Asia/Singapore');
    expect(sheet('Share a summary').getByLabelText('A question to go with it')).toHaveValue('What can wait?');
    await tap(sheet('Share a summary').getByRole('button', { name: 'Share' }));
    expect(gateway.fake.shared()[0]).toContain('The week of Monday 11 January 2027');
  });

  it('has nothing to share when every line is out, and says that rather than sharing a blank', async () => {
    const seed = {
      ...SEEDS.empty,
      handoff: { day: { lines: [{ id: 'one', text: 'A single line', included: true }], question: '' } },
    };
    const { gateway } = await showDirection(seed);
    await tap(button('Share a summary'));
    await tap(sheet('Share a summary').getByLabelText('A single line'));
    await tap(sheet('Share a summary').getByRole('button', { name: 'Share' }));

    expect(sheet('Share a summary').getByRole('alert')).toHaveTextContent(
      'Every line is out, so there is nothing to share.'
    );
    expect(gateway.fake.shared()).toEqual([]);
  });

  it('says so when the summary cannot be made', async () => {
    const { gateway } = await showDirection(SEEDS.populated);
    gateway.fake.failNext('buildHandoff');
    await tap(button('Share a summary'));

    expect(sheet('Share a summary').getByRole('alert')).toHaveTextContent('The summary could not be made.');
    expect(sheet('Share a summary').queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('bringing something in', () => {
  /** Fictional from end to end. */
  const FIRST = {
    items: [
      { id: 'lantern-1', rev: 2, summary: 'Lantern paper arrives', detail: 'Thursday 14 January' },
      { id: 'kite-1', rev: 1, summary: 'Kite festival tickets', detail: 'Collect by Friday 15 January' },
    ],
  };
  const SECOND = {
    items: [
      { id: 'lantern-1', rev: 2, summary: 'Lantern paper arrives' },
      { id: 'lantern-1b', rev: 1, summary: 'Glue, too', unclear: true, detail: 'Accepting adds it to the lantern.' },
      { id: 'old-1', rev: 1, summary: 'A deadline in December', expires: '2026-12-20' },
      { id: 'own-1', rev: 1, summary: 'Direction: Project sign-off', origin: 'meridian' },
      { id: 'kite-1', rev: 0, summary: 'Kite festival tickets, maybe' },
      { id: 'fresh-1', rev: 1, summary: 'A table for four' },
    ],
  };

  async function bring(value: unknown): Promise<void> {
    await tap(button('Bring something in'));
    fill(
      sheet('Bring something in').getByLabelText('Paste what the assistant gave you'),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
    await tap(sheet('Bring something in').getByRole('button', { name: 'Preview' }));
  }

  it('takes only what was ticked, and nothing is ticked to begin with', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    const apply = vi.spyOn(gateway, 'applyInbound');
    await bring(FIRST);
    const dialog = sheet('Bring something in');

    for (const box of dialog.getAllByRole('checkbox')) expect(box).not.toBeChecked();
    expect(dialog.getByLabelText('Lantern paper arrives')).toHaveAccessibleDescription('New · Thursday 14 January');
    await tap(dialog.getByRole('button', { name: 'Apply' }));
    expect(dialog.getByRole('alert')).toHaveTextContent('Tick what you want to accept first.');
    expect(apply).not.toHaveBeenCalled();

    await tap(dialog.getByLabelText('Lantern paper arrives'));
    await tap(dialog.getByRole('button', { name: 'Apply' }));
    await sheetGone();

    expect(apply).toHaveBeenCalledWith(expect.any(String), ['lantern-1']);
    expect(section().getByRole('status')).toHaveTextContent('One item accepted.');
  });

  it('says what each of the rest is, and gives them no tick', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await bring(FIRST);
    await tap(sheet('Bring something in').getByLabelText('Lantern paper arrives'));
    await tap(sheet('Bring something in').getByLabelText('Kite festival tickets'));
    await tap(sheet('Bring something in').getByRole('button', { name: 'Apply' }));
    await sheetGone();

    await bring(SECOND);
    const dialog = sheet('Bring something in');

    expect(dialog.getAllByRole('checkbox').map(box => box.closest('label')?.textContent)).toEqual([
      'Glue, too',
      'A table for four',
    ]);
    expect(dialog.getByLabelText('Glue, too')).toHaveAccessibleDescription(
      'Needs a choice · Accepting adds it to the lantern.'
    );
    expect(dialog.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Lantern paper arrivesAlready here',
      'A deadline in DecemberOut of date',
      'Direction: Project sign-offCame from Meridian',
      'Kite festival tickets, maybeOlder than what is here',
    ]);
    expect(gateway.fake.writes()).toEqual(['applyInbound']);
  });

  it('loses only the entry it could not read, and says which field was wrong with it', async () => {
    await showDirection(SEEDS.empty);
    await bring({ items: [{ id: 'nameless-1', rev: 1 }, ...FIRST.items] });
    const dialog = sheet('Bring something in');

    expect(dialog.getAllByRole('checkbox')).toHaveLength(2);
    expect(dialog.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Entry 1Could not be read · summary is missing.',
    ]);
  });

  it('never offers a tick on those five, whatever the gateway says', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    vi.spyOn(gateway, 'previewInbound').mockResolvedValue({
      ok: true,
      token: 't',
      items: (['duplicate', 'stale', 'expired', 'echo', 'unreadable'] as const).map(verdict => ({
        id: verdict,
        summary: verdict,
        verdict,
        detail: null,
        acceptable: true,
      })),
    });
    await bring(FIRST);

    const dialog = sheet('Bring something in');
    expect(dialog.queryByRole('checkbox')).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(dialog.getByText('Nothing here needs accepting')).toBeInTheDocument();
  });

  it('shows the gateway’s own words for what it cannot read, and keeps the text', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await bring('Dear Meridian,');

    const field = sheet('Bring something in').getByLabelText('Paste what the assistant gave you');
    expect(field).toHaveAccessibleDescription(
      'There is nothing here Meridian can read. It expects the assistant’s exchange format. You will see each item, and choose, before anything is taken in.'
    );
    expect(field).toHaveValue('Dear Meridian,');
    expect(gateway.fake.writes()).toEqual([]);
  });

  it('looks again when accepting is refused, and keeps the ticks that still mean something', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await bring(FIRST);
    await tap(sheet('Bring something in').getByLabelText('Lantern paper arrives'));
    await tap(sheet('Bring something in').getByLabelText('Kite festival tickets'));

    // The other device takes one of the two first.
    const elsewhere = await gateway.previewInbound(JSON.stringify(FIRST));
    if (!elsewhere.ok) throw new Error('the preview was refused');
    await gateway.applyInbound(elsewhere.token, ['lantern-1']);
    gateway.fake.failNext('applyInbound');
    await tap(sheet('Bring something in').getByRole('button', { name: 'Apply' }));

    const dialog = sheet('Bring something in');
    expect(dialog.getByRole('alert')).toHaveTextContent(/^Nothing was accepted\./);
    expect(dialog.getAllByRole('checkbox')).toHaveLength(1);
    expect(dialog.getByLabelText('Kite festival tickets')).toBeChecked();
    expect(dialog.getByRole('listitem')).toHaveTextContent('Lantern paper arrivesAlready here');

    await tap(dialog.getByRole('button', { name: 'Apply' }));
    await sheetGone();
    expect(section().getByRole('status')).toHaveTextContent('One item accepted.');
  });

  it('writes nothing when it is cancelled', async () => {
    const { gateway } = await showDirection(SEEDS.empty);
    await bring(FIRST);
    await tap(sheet('Bring something in').getByLabelText('Kite festival tickets'));
    await tap(sheet('Bring something in').getByRole('button', { name: 'Cancel' }));
    await sheetGone();

    expect(gateway.fake.writes()).toEqual([]);
    expect(section().getByRole('status')).toBeEmptyDOMElement();
  });
});
