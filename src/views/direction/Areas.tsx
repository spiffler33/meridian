/**
 * The five areas.
 *
 * Closed, each is a dot, a name and the state of its light in words. Opened in
 * place, it holds what "enough" means there, three things the owner can say
 * about it, and its name. There is no total, no comparison between areas, and
 * no area that looks worse for having nothing in it.
 */

import { useId, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import type { Area, Goal } from '../../direction/types';
import { AREAS, DEFAULT_AREA_LABELS } from '../../direction/types';
import { GoalEditor } from './GoalEditor';
import { Keeping } from './Keeping';
import { Dot, Editor, Field, MAX_SENTENCE, Outcome, Problem, Remove, Section } from './parts';
import { useDirection, useInlineEditor, useWrite } from './useDirection';
import { KIND_WORDS, areaLabel, countWords, sentence, windowWords } from './words';

// ============================================================================
// What enough means
// ============================================================================

function GoalRow({ goal }: { goal: Goal }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const { open, show, hide, opener } = useInlineEditor();

  if (open) {
    return (
      <li>
        <GoalEditor area={goal.area} goal={goal} onDone={hide} />
      </li>
    );
  }

  const facts = [
    // Only a settings file pauses one. It is still the owner's, so it is still shown.
    goal.active ? null : 'paused',
    KIND_WORDS[goal.kind],
    countWords(goal),
    goal.window ? windowWords(goal.window) : null,
    goal.intentionYear === undefined ? null : `your intention for ${goal.intentionYear}`,
  ].filter(fact => fact !== null);

  return (
    <li>
      <p className="lk-text lkd-own">{goal.text}</p>
      <p className="lk-small">{sentence(facts.join(' · '))}</p>
      <Keeping kind="goal" record={goal} name={goal.text} />
      <div className="lkd-actions">
        <button
          ref={opener}
          type="button"
          className="lk-link"
          aria-label={`Edit ${goal.text}`}
          onClick={show}
        >
          Edit
        </button>
        <Remove what={goal.text} onRemove={() => void run(() => gateway.removeGoal(goal.id))} />
      </div>
      {failed ? <Problem>It was not removed. Nothing has changed; try again.</Problem> : null}
    </li>
  );
}

function Enough({ area }: { area: Area }) {
  const { snapshot } = useDirection();
  const { open, show, hide, opener } = useInlineEditor();
  const { labels } = snapshot.profile.preferences;
  const goals = snapshot.profile.goals.filter(goal => goal.area === area);

  return (
    <>
      <h4 className="lk-kicker lkd-sub">What enough means</h4>
      {goals.length === 0 && !open ? <p className="lk-small">Nothing written here.</p> : null}
      {goals.length === 0 ? null : (
        <ul className="lkd-list">
          {goals.map(goal => (
            <GoalRow key={goal.id} goal={goal} />
          ))}
        </ul>
      )}
      {open ? (
        <GoalEditor area={area} onDone={hide} />
      ) : (
        <button
          ref={opener}
          type="button"
          className="lk-link lkd-add"
          aria-label={`Add to ${areaLabel(labels, area)}`}
          onClick={show}
        >
          <Icon name="plus" />
          Add
        </button>
      )}
    </>
  );
}

// ============================================================================
// Saying how it is
// ============================================================================

type Saying = 'enough' | 'attention' | 'ease';

const SAYINGS: { stance: Saying; label: string }[] = [
  { stance: 'enough', label: 'Enough for now' },
  { stance: 'attention', label: 'Needs attention' },
  { stance: 'ease', label: 'Going easy' },
];

/** The report just made. It can be taken back for as long as the screen is open. */
interface Said {
  id: string;
  stance: Saying;
  label: string;
}

function HowItIs({ area, said, onSaid }: { area: Area; said: Said | null; onSaid: (said: Said | null) => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const heading = useId();
  const [note, setNote] = useState<string | null>(null);

  const say = (stance: Saying, label: string) => {
    const words = note?.trim() ?? '';
    // Said already, a moment ago. Saying it again would leave the undo able to
    // take back only one of the two.
    if (said?.stance === stance && words === '') return;
    void run(async () => {
      const id = await gateway.report({ areas: [area], stance, ...(words === '' ? {} : { note: words }) });
      onSaid({ id, stance, label });
      setNote(null);
    });
  };

  return (
    <>
      <h4 id={heading} className="lk-kicker lkd-sub">
        How it is
      </h4>
      <div className="lkd-pills" role="group" aria-labelledby={heading}>
        {SAYINGS.map(({ stance, label }) => (
          <button
            key={stance}
            type="button"
            className="lkd-say"
            onClick={() => say(stance, label)}
          >
            {label}
          </button>
        ))}
      </div>
      {failed ? <Problem>That did not go through. Nothing was recorded; try again.</Problem> : null}
      <div className="lkd-said">
        <Outcome>{said ? `Noted: ${said.label.toLowerCase()}.` : null}</Outcome>
        {said ? (
          <button
            type="button"
            className="lk-link"
            aria-label={`Undo ${said.label.toLowerCase()}`}
            onClick={() =>
              void run(async () => {
                await gateway.retractReport(said.id);
                onSaid(null);
              })
            }
          >
            Undo
          </button>
        ) : null}
      </div>
      {note === null ? (
        <button type="button" className="lk-link lkd-add" onClick={() => setNote('')}>
          With a note
        </button>
      ) : (
        <Field label="A note" hint="It goes with whichever of the three you tap.">
          {wiring => (
            <textarea
              {...wiring}
              className="lk-field"
              rows={2}
              autoFocus
              maxLength={MAX_SENTENCE}
              value={note}
              onChange={event => setNote(event.target.value)}
            />
          )}
        </Field>
      )}
    </>
  );
}

// ============================================================================
// The name
// ============================================================================

/** A name has to be readable on the water as well, where each light has a fifth of the width. */
const NAME_LENGTH = 24;

function RenameEditor({ area, onDone }: { area: Area; onDone: () => void }) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const label = areaLabel(snapshot.profile.preferences.labels, area);
  const [text, setText] = useState(label);

  return (
    <Editor
      label={`Rename ${label}`}
      failed={failed}
      onSave={() =>
        void run(() => gateway.rename(area, text.trim())).then(saved => {
          if (saved) onDone();
        })
      }
      onCancel={onDone}
    >
      <Field label="Name" hint={`Leave it empty to go back to ${DEFAULT_AREA_LABELS[area]}.`}>
        {wiring => (
          <input
            {...wiring}
            type="text"
            className="lk-field"
            autoFocus
            autoComplete="off"
            maxLength={NAME_LENGTH}
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>
    </Editor>
  );
}

function Naming({ area }: { area: Area }) {
  const { snapshot } = useDirection();
  const { open, show, hide, opener } = useInlineEditor();
  if (open) return <RenameEditor area={area} onDone={hide} />;
  return (
    <button ref={opener} type="button" className="lk-link lkd-add" onClick={show}>
      Rename {areaLabel(snapshot.profile.preferences.labels, area)}
    </button>
  );
}

// ============================================================================
// One area, and the five
// ============================================================================

function AreaRow({ area }: { area: Area }) {
  const { snapshot } = useDirection();
  const [open, setOpen] = useState(false);
  // Held out here so that folding the row does not lose the undo.
  const [said, setSaid] = useState<Said | null>(null);
  const panel = useId();

  return (
    <li>
      <h3>
        <button
          type="button"
          className="lkd-row"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => setOpen(!open)}
        >
          <Dot area={area} />
          <span className="lkd-row-words">
            <span className="lkd-name">
              {areaLabel(snapshot.profile.preferences.labels, area)}
              <span className="lkd-aside">, </span>
            </span>
            <span className="lk-small">{snapshot.lights[area].words}</span>
          </span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} />
        </button>
      </h3>
      {open ? (
        <div id={panel} className="lkd-panel">
          <Enough area={area} />
          <HowItIs area={area} said={said} onSaid={setSaid} />
          <Naming area={area} />
        </div>
      ) : null}
    </li>
  );
}

export function Areas() {
  return (
    <Section title="Areas">
      <ul className="lkd-list">
        {AREAS.map(area => (
          <AreaRow key={area} area={area} />
        ))}
      </ul>
    </Section>
  );
}
