/**
 * The settings file — a private way in and out, with a preview in between.
 *
 * Importing never writes on sight. The sheet lists only what would change, the
 * owner chooses where it is kept, and "this device only" is what is chosen
 * until they say otherwise. Cancel at any point has written nothing, and the
 * last import can be taken back from the page for as long as it still can.
 */

import { useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { Sheet } from '../../components/lake/Sheet';
import type { Scope } from '../../direction/types';
import { useLayer } from '../../hooks/useLayer';
import type { ImportOutcome, ImportPlace, ImportPreview } from './gateway';
import { Field, Outcome, Problem, Section, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';

/** Far beyond any settings file, far below anything that would hang a phone to read. */
const MAX_FILE_BYTES = 1_000_000;

const KEEPING: { scope: Scope; label: string; hint: string }[] = [
  {
    scope: 'device',
    label: 'This device only',
    hint: 'Nothing is written to your journal. Your other devices will not show these until you import the file there too, or keep it in your journal.',
  },
  {
    scope: 'journal',
    label: 'My journal, on all my devices',
    hint: 'Written to your journal, and backed up with everything else in it.',
  },
];

// ============================================================================
// What a file comes to, in words
// ============================================================================

const STAYS = 'These stay as they are unless you keep this file in your journal.';

function counted(count: number, one: string): string {
  return `${count} ${count === 1 ? one : `${one}s`}`;
}

/** `17 goals in this file: 12 habits, 5 intentions.` */
function holdsWords({ goals, habits, intentions }: { goals: number; habits: number; intentions: number }): string {
  const others = goals - habits - intentions;
  const kinds = [
    habits > 0 ? counted(habits, 'habit') : null,
    intentions > 0 ? counted(intentions, 'intention') : null,
    others > 0 ? counted(others, 'other') : null,
  ].filter(words => words !== null);
  return `${counted(goals, 'goal')} in this file: ${kinds.join(', ')}.`;
}

/** What becomes of them in one place. */
function landsWords(inFile: number, { goals }: ImportPlace): string {
  if (goals.added === inFile) return inFile === 1 ? 'It would be added.' : `All ${inFile} would be added.`;
  const landing = goals.added + goals.changed;
  if (landing + goals.kept === 0) return inFile === 1 ? 'It is already here as the file has it.' : 'All of them are already here as the file has them.';
  const same = inFile - landing - goals.kept;
  const parts = [
    landing > 0 ? `${landing} will be added or changed here` : null,
    goals.kept > 0 ? `${goals.kept} ${goals.kept === 1 ? 'stays as it is' : 'stay as they are'} in your journal` : null,
    same > 0 ? `${same} ${same === 1 ? 'is' : 'are'} already here as the file has ${same === 1 ? 'it' : 'them'}` : null,
  ].filter(words => words !== null);
  return `${parts.join('; ')}.`;
}

/** What an import did, and what it did not. Only ever the whole of it. */
function doneWords(scope: Scope, { keptInJournal }: ImportOutcome): string {
  const done = scope === 'device' ? 'Imported, on this device only.' : 'Imported, into your journal.';
  const left = keptInJournal.length;
  if (left === 0) return done;
  return `${done} ${left === 1 ? 'One was left as it is, because it is' : `${left} were left as they are, because they are`} already in your journal: ${keptInJournal.join('; ')}.`;
}

// ============================================================================
// Import
// ============================================================================

function ImportFlow({ onApplied, onCancel }: { onApplied: (scope: Scope, outcome: ImportOutcome) => void; onCancel: () => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>('device');
  const [chosen, setChosen] = useState(false);

  const look = async (source: string) => {
    setProblem(null);
    try {
      const next = await gateway.previewImport(source);
      setPreview(next);
      // Where the owner has already chosen, a second look does not choose for them.
      if (next.ok && !chosen) setScope(next.opensOn);
      if (!next.ok) setProblem(next.error);
    } catch {
      setPreview(null);
      setProblem('It could not be read just now. Nothing was written; try again.');
    }
  };

  const choose = async (file: File | undefined) => {
    if (file === undefined) return;
    if (file.size > MAX_FILE_BYTES) {
      setProblem('That file is too large to be a settings file. Nothing was read.');
      return;
    }
    let source: string;
    try {
      source = await file.text();
    } catch {
      setProblem('That file could not be opened. Nothing was written.');
      return;
    }
    setText(source);
    await look(source);
  };

  const apply = async (token: string) => {
    let outcome: ImportOutcome | null = null;
    const landed = await run(async () => {
      outcome = await gateway.applyImport(token, scope);
    });
    if (landed && outcome !== null) onApplied(scope, outcome);
    // Refused, most often because something moved since the preview was made.
    // What is on screen has to be what a second try would do.
    else await look(text);
  };

  if (preview?.ok) {
    const { places, opensOn, holds, unmentioned, ignored, token } = preview;
    const place = places[scope];
    const { changes, keptInJournal } = place;
    const isNews = Object.values(places).some(one => one.changes.length > 0);
    return (
      <>
        {failed ? <Problem>It was not applied, and nothing has changed. This is what it would do now.</Problem> : null}
        {holds.goals === 0 ? null : (
          <p className="lk-text">
            {holdsWords(holds)} {landsWords(holds.goals, place)}
          </p>
        )}
        {unmentioned.length > 0 ? (
          <>
            <p className="lk-small">
              {unmentioned.length === 1
                ? 'The one you already have that this file does not mention stays as it is.'
                : `The ${unmentioned.length} you already have that this file does not mention stay as they are.`}
              {place.goals.added > 0 ? ' If one of these is also in the file under another id, it would be here twice.' : null}
            </p>
            <ul className="lk-small lkd-ignored" aria-label="Not mentioned in this file">
              {unmentioned.map((name, index) => (
                <li key={`${index}-${name}`}>{name}</li>
              ))}
            </ul>
          </>
        ) : null}

        {ignored.length > 0 ? (
          <>
            <h3 className="lk-kicker lkd-sub">Not read</h3>
            <p className="lk-small">
              These are in the file and not in anything below. This build does not know them, and nothing will come of them.
            </p>
            <ul className="lk-small lkd-ignored">
              {ignored.map(field => (
                <li key={field}>{field}</li>
              ))}
            </ul>
          </>
        ) : null}

        {isNews ? (
          <fieldset className="lkd-field lkd-where">
            <legend className="lkd-label">Where to keep it</legend>
            {opensOn === 'journal' ? (
              <p className="lk-small">Some of these are already in your journal, so changes to them have to go there.</p>
            ) : null}
            {KEEPING.map(entry => (
              <Tick
                key={entry.scope}
                type="radio"
                name="import-scope"
                checked={scope === entry.scope}
                onChange={() => {
                  setChosen(true);
                  setScope(entry.scope);
                }}
                hint={entry.hint}
              >
                {entry.label}
              </Tick>
            ))}
          </fieldset>
        ) : null}

        {keptInJournal.length > 0 ? (
          <>
            <h3 className="lk-kicker lkd-sub">Already in your journal</h3>
            <p className="lk-small">{STAYS}</p>
            <ul className="lk-small lkd-ignored">
              {keptInJournal.map((name, index) => (
                <li key={`${index}-${name}`}>{name}</li>
              ))}
            </ul>
          </>
        ) : null}

        {changes.length === 0 ? (
          <p className="lk-text">{isNews || keptInJournal.length > 0 ? 'Nothing would change here.' : 'Nothing in this file would change anything.'}</p>
        ) : (
          <>
            <h3 className="lk-kicker lkd-sub">What would change</h3>
            <ul className="lkd-list lkd-changes">
              {changes.map((change, index) => (
                <li key={`${index}-${change.path}`}>
                  <p className="lk-small">{change.path}</p>
                  <p className="lk-text lkd-own">
                    <span className="lkd-before">{change.before ?? 'not set'}</span>
                    <span aria-hidden="true"> → </span>
                    <span className="lkd-aside"> becomes </span>
                    {change.after ?? 'not set'}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="lkd-buttons">
          {changes.length === 0 ? null : (
            <button type="button" className="lk-option lk-primary" onClick={() => void apply(token)}>
              Apply
            </button>
          )}
          <button type="button" className="lk-link" onClick={onCancel}>
            {changes.length === 0 ? 'Close' : 'Cancel'}
          </button>
        </div>
      </>
    );
  }

  return (
    <form
      className="lkd-editor"
      aria-label="Import settings"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        if (text.trim() === '') setProblem('Choose a file, or paste its text first.');
        else void look(text);
      }}
    >
      <p className="lk-text">You will see what would change before anything does.</p>
      <label className="lkd-file">
        <input
          type="file"
          accept=".json,application/json"
          onChange={event => {
            const input = event.target;
            void choose(input.files?.[0]).finally(() => {
              // So that choosing the same file again, once it is fixed, is a change.
              input.value = '';
            });
          }}
        />
        <span className="lk-option">
          Choose a file
          <Icon name="upload" size={18} />
        </span>
      </label>
      <Field label="Or paste its text" error={problem}>
        {wiring => (
          <textarea
            {...wiring}
            className="lk-field"
            rows={4}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>
      <div className="lkd-buttons">
        <button type="submit" className="lk-option lk-primary">
          Preview
        </button>
        <button type="button" className="lk-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ============================================================================
// Export
// ============================================================================

/** Long enough for any browser to have started reading the file it was handed. */
const REVOKE_AFTER_MS = 10_000;

function handToBrowser(json: string, name: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: Safari is still opening it when `click` returns.
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

// ============================================================================
// The section
// ============================================================================

export function SettingsFile() {
  const { gateway, snapshot } = useDirection();
  const importing = useLayer('sheet:direction:import');
  const exporting = useWrite();
  const undoing = useWrite();
  const [said, setSaid] = useState<string | null>(null);
  const [spent, setSpent] = useState(false);

  const exportFile = () => {
    const name = `meridian-settings-${snapshot.localDay}.json`;
    setSaid(null);
    void exporting.run(async () => {
      handToBrowser(await gateway.exportSettings(), name);
      setSaid(`Handed to the browser as ${name}.`);
    });
  };

  const undo = () => {
    setSaid(null);
    void undoing.run(async () => {
      const undone = await gateway.undoImport();
      setSpent(!undone);
      // True whether all of it went back or something had been changed since.
      if (undone) setSaid('The import is undone. Anything you changed after it stays as you left it.');
    });
  };

  return (
    <Section title="Settings file">
      <p className="lk-small">
        Area names, the work morning, goals and contexts, in a file of your own. It never holds a token, a key or any
        other secret.
      </p>
      <div className="lkd-actions">
        <button type="button" className="lk-link" onClick={importing.show}>
          Import settings
        </button>
        <button type="button" className="lk-link" onClick={exportFile}>
          Export settings
        </button>
        {snapshot.canUndoImport ? (
          <button type="button" className="lk-link" onClick={undo}>
            Undo the import
          </button>
        ) : null}
      </div>
      <Outcome>{said}</Outcome>
      {exporting.failed ? <Problem>The file could not be made. Try again.</Problem> : null}
      {undoing.failed ? <Problem>It was not undone. Nothing has changed; try again.</Problem> : null}
      {spent ? (
        <Problem>That import can no longer be undone: something it touched has changed since.</Problem>
      ) : null}

      <Sheet
        open={importing.open}
        onClose={importing.hide}
        label="Import settings"
        kicker="Settings file"
        title="Import settings"
      >
        <ImportFlow
          onCancel={importing.hide}
          onApplied={(scope, outcome) => {
            setSpent(false);
            setSaid(doneWords(scope, outcome));
            importing.hide();
          }}
        />
      </Sheet>
    </Section>
  );
}
