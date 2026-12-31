/**
 * The work morning — an optional lens, off until the owner turns it on.
 *
 * It protects a stretch of a working day and says what the stretch is for. It
 * is not a checklist: inside the window one tap covers the whole of it, a part
 * can be covered on its own, and past the cutoff the question is not asked at
 * all. Nothing here says a morning was missed.
 */

import { useId, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import type { MorningPart, WorkMorning as Lens } from '../../direction/types';
import { randomToken } from '../../lib/random';
import type { MorningState } from './gateway';
import { Editor, MAX_NAME, Problem, Remove, Section } from './parts';
import { useDirection, useInlineEditor, useWrite } from './useDirection';
import type { WindowText } from './WindowFields';
import { WindowFields, readWindow, windowText } from './WindowFields';
import { sentence, windowWords } from './words';

/** What `morningPart` holds for the whole morning in one. */
const WHOLE = 'all';

/**
 * What the editor opens with the first time. Suggestions on a form, not
 * settings: nothing is kept until it is saved, and every one can be changed or
 * taken out first.
 */
const SUGGESTED: { window: WindowText; parts: MorningPart[] } = {
  window: { start: '09:00', end: '12:00', days: [1, 2, 3, 4, 5] },
  parts: [
    { id: 'replies', label: 'Replies that matter' },
    { id: 'team', label: 'Direction for the team' },
    { id: 'piece', label: 'One real piece of work' },
  ],
};

/** More than this is a list of tasks, and the settings file reads no more. */
const MAX_PARTS = 12;

/** Bytes of hex in a part's id where the browser mints no UUIDs. A part is only told from its siblings. */
const PART_ID_BYTES = 8;

// ============================================================================
// Setting it up
// ============================================================================

function LensEditor({ lens, onDone }: { lens: Lens | null; onDone: () => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const legend = useId();
  const [hours, setHours] = useState(() => windowText(lens?.window, SUGGESTED.window));
  const [parts, setParts] = useState<MorningPart[]>(lens?.parts ?? SUGGESTED.parts);
  const [added, setAdded] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const read = readWindow(hours);

  const save = async () => {
    if ('error' in read) {
      setAttempt(attempt + 1);
      return;
    }
    const kept = parts.map(part => ({ ...part, label: part.label.trim() })).filter(part => part.label !== '');
    if (await run(() => gateway.saveWorkMorning({ enabled: true, window: read.window, parts: kept }))) onDone();
  };

  return (
    <Editor
      label="Work morning"
      failed={failed}
      saveLabel={lens?.enabled ? 'Save' : 'Turn on'}
      attempt={attempt}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <WindowFields
        value={hours}
        onChange={setHours}
        startLabel="Starts"
        endLabel="Cutoff"
        error={attempt > 0 && 'error' in read ? read.error : null}
      />
      <div role="group" aria-labelledby={legend}>
        <p id={legend} className="lkd-label">
          What it is for
        </p>
        {parts.map((part, index) => (
          <div key={part.id} className="lkd-part">
            <input
              type="text"
              className="lk-field"
              aria-label={`Part ${index + 1}`}
              autoComplete="off"
              autoFocus={part.id === added}
              maxLength={MAX_NAME}
              value={part.label}
              onChange={event =>
                setParts(parts.map(entry => (entry === part ? { ...part, label: event.target.value } : entry)))
              }
            />
            <button
              type="button"
              className="lk-link"
              aria-label={`Take out ${part.label || `part ${index + 1}`}`}
              onClick={() => setParts(parts.filter(entry => entry !== part))}
            >
              <Icon name="x" size={18} />
            </button>
          </div>
        ))}
        {parts.length < MAX_PARTS ? (
          <button
            type="button"
            className="lk-link lkd-add"
            onClick={() => {
              // Never the id of one taken out earlier: today's report about that one is not about this.
              const id = randomToken(PART_ID_BYTES) ?? `part-${Date.now()}`;
              setParts([...parts, { id, label: '' }]);
              setAdded(id);
            }}
          >
            <Icon name="plus" />
            Add a part
          </button>
        ) : null}
        {parts.length === 0 ? <p className="lk-small">With none, one tap covers the whole morning.</p> : null}
      </div>
    </Editor>
  );
}

// ============================================================================
// Covering it, while there is a morning to cover
// ============================================================================

interface CoverProps {
  /** What there is to cover: `The whole morning`, or a part in the owner's words. */
  label: string;
  part: string;
  covered: boolean;
  /** The reports that can be taken back. None when it is known some other way. */
  reportIds: string[];
}

function Cover({ label, part, covered, reportIds }: CoverProps) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  // Pressed from here, so what replaces the pressed control takes its focus.
  const [pressed, setPressed] = useState(false);
  const whole = part === WHOLE;

  const act = (write: () => Promise<unknown>) => {
    setPressed(true);
    void run(write);
  };

  return (
    <div className={whole ? 'lkd-cover lkd-wide' : 'lkd-cover'}>
      {covered ? (
        <span className="lkd-covered">
          <span className="lkd-covered-words" role="status">
            <Icon name="check" />
            <span>
              {label}
              {whole ? ' is covered' : <span className="lkd-aside"> is covered</span>}
            </span>
          </span>
          {reportIds.length > 0 ? (
            <button
              type="button"
              className="lk-link"
              aria-label={`Undo covering ${whole ? 'the whole morning' : label}`}
              autoFocus={pressed}
              onClick={() =>
                act(async () => {
                  for (const id of reportIds) await gateway.retractReport(id);
                })
              }
            >
              Undo
            </button>
          ) : null}
        </span>
      ) : (
        <button
          type="button"
          className="lkd-say"
          autoFocus={pressed}
          onClick={() => act(() => gateway.report({ areas: ['work'], morningPart: part }))}
        >
          {label}
        </button>
      )}
      {failed ? <Problem>That did not go through; try again.</Problem> : null}
    </div>
  );
}

function ThisMorning({ lens, morning }: { lens: Lens; morning: MorningState }) {
  const reportsOf = (part: string) => morning.reports.filter(report => report.part === part).map(report => report.id);
  const whole = morning.covered.includes(WHOLE);
  return (
    <div className="lkd-morning">
      {whole ? null : <h3 className="lk-kicker lkd-sub">Tap what is covered</h3>}
      <Cover label="The whole morning" part={WHOLE} covered={whole} reportIds={reportsOf(WHOLE)} />
      {/* The whole contains its parts: once it is covered there is nothing left to say about them. */}
      {whole ? null : (
        <div className="lkd-pills lkd-covers">
          {lens.parts.map(part => (
            <Cover
              key={part.id}
              label={part.label}
              part={part.id}
              covered={morning.covered.includes(part.id)}
              reportIds={reportsOf(part.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// The section
// ============================================================================

export function WorkMorning() {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const { open, show, hide, opener } = useInlineEditor();
  const lens = snapshot.profile.preferences.workMorning;
  // Outside its window there is nothing to cover and nothing to say about it.
  const asking = lens?.enabled && snapshot.morning?.inWindow ? snapshot.morning : null;

  const switchTo = (enabled: boolean) => {
    if (lens !== null) void run(() => gateway.saveWorkMorning({ ...lens, enabled }));
  };

  return (
    <Section title="Work morning">
      {lens?.enabled ? null : (
        <p className="lk-small">
          Off. It keeps part of a working day for what matters most there, and stops asking at a cutoff.
        </p>
      )}
      {lens !== null && !open ? (
        <div className={lens.enabled ? undefined : 'lkd-off'}>
          <p className="lkd-name">{sentence(windowWords(lens.window))}</p>
          {asking ? (
            <ThisMorning lens={lens} morning={asking} />
          ) : lens.parts.length > 0 ? (
            <p className="lk-small">{lens.parts.map(part => part.label).join(' · ')}</p>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <LensEditor lens={lens} onDone={hide} />
      ) : lens === null ? (
        <button
          ref={opener}
          type="button"
          className="lk-link lkd-add"
          aria-label="Set one up: a work morning"
          onClick={show}
        >
          <Icon name="plus" />
          Set one up
        </button>
      ) : (
        <div className="lkd-actions">
          <button
            type="button"
            className="lk-link"
            aria-label={`${lens.enabled ? 'Turn off' : 'Turn on'} the work morning`}
            onClick={() => switchTo(!lens.enabled)}
          >
            {lens.enabled ? 'Turn off' : 'Turn on'}
          </button>
          <button ref={opener} type="button" className="lk-link" aria-label="Edit the work morning" onClick={show}>
            Edit
          </button>
          {lens.enabled ? null : (
            <Remove what="the work morning" onRemove={() => void run(() => gateway.saveWorkMorning(null))} />
          )}
        </div>
      )}
      {failed ? <Problem>That did not go through. Nothing has changed; try again.</Problem> : null}
    </Section>
  );
}
