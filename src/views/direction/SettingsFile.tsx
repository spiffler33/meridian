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
import type { ImportPreview } from './gateway';
import { Field, Outcome, Problem, Section, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';

/** Far beyond any settings file, far below anything that would hang a phone to read. */
const MAX_FILE_BYTES = 1_000_000;

const KEEPING: { scope: Scope; label: string; hint: string }[] = [
  { scope: 'device', label: 'This device only', hint: 'Nothing is written to your journal.' },
  {
    scope: 'journal',
    label: 'My journal, on all my devices',
    hint: 'Written to your journal, and backed up with everything else in it.',
  },
];

// ============================================================================
// Import
// ============================================================================

function ImportFlow({ onApplied, onCancel }: { onApplied: (scope: Scope) => void; onCancel: () => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>('device');

  const look = async (source: string) => {
    setProblem(null);
    try {
      const next = await gateway.previewImport(source);
      setPreview(next);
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
    if (await run(() => gateway.applyImport(token, scope))) onApplied(scope);
    // Refused, most often because something moved since the preview was made.
    // What is on screen has to be what a second try would do.
    else await look(text);
  };

  if (preview?.ok) {
    const { changes, ignored, token } = preview;
    return (
      <>
        {failed ? <Problem>It was not applied, and nothing has changed. This is what it would do now.</Problem> : null}
        {changes.length === 0 ? (
          <p className="lk-text">Nothing in this file would change anything.</p>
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
        {ignored.length > 0 ? (
          <>
            <h3 className="lk-kicker lkd-sub">Not read</h3>
            <p className="lk-small">This build does not know these fields, and leaves them out.</p>
            <ul className="lk-small lkd-ignored">
              {ignored.map(field => (
                <li key={field}>{field}</li>
              ))}
            </ul>
          </>
        ) : null}

        {changes.length === 0 ? null : (
          <fieldset className="lkd-field lkd-where">
            <legend className="lkd-label">Where to keep it</legend>
            {KEEPING.map(entry => (
              <Tick
                key={entry.scope}
                type="radio"
                name="import-scope"
                checked={scope === entry.scope}
                onChange={() => setScope(entry.scope)}
                hint={entry.hint}
              >
                {entry.label}
              </Tick>
            ))}
          </fieldset>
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
          onApplied={scope => {
            setSpent(false);
            setSaid(scope === 'device' ? 'Imported, on this device only.' : 'Imported, into your journal.');
            importing.hide();
          }}
        />
      </Sheet>
    </Section>
  );
}
