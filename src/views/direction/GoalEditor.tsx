/**
 * One goal: a sentence in the owner's words, what kind of thing it is, and —
 * only if they want one — a number.
 *
 * The number changes sides with the kind. For something protected or wished
 * for it is a floor; for a limit it is a ceiling, and it is worded as one
 * everywhere, because a ceiling shown as a target is an instruction to spend it.
 */

import { useId, useState } from 'react';

import type { Per } from '../../direction/habitTypes';
import type { Area, Goal } from '../../direction/types';
import { yearOf } from './days';
import type { GoalDraft } from './gateway';
import { Keeping } from './Keeping';
import { Editor, Field, MAX_SENTENCE, Pill, PillGroup, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';
import { areaLabel } from './words';

const KINDS: { kind: Goal['kind']; label: string; hint: string }[] = [
  { kind: 'commitment', label: 'Protected', hint: 'Kept, unless something fixed is in the way.' },
  { kind: 'wish', label: 'A wish', hint: 'Good when there is room. Nothing is owed.' },
  { kind: 'limit', label: 'A limit', hint: 'A ceiling, never something to reach.' },
];

/** What is stored reads back only up to here. */
const MOST_TIMES = 1000;

interface GoalEditorProps {
  area: Area;
  /** Absent for a new one. */
  goal?: Goal;
  onDone: () => void;
}

export function GoalEditor({ area, goal, onDone }: GoalEditorProps) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const group = useId();
  const year = yearOf(snapshot.localDay);
  const name = areaLabel(snapshot.profile.preferences.labels, area);

  const [text, setText] = useState(goal?.text ?? '');
  const [kind, setKind] = useState<Goal['kind']>(goal?.kind ?? 'wish');
  const [counting, setCounting] = useState(goal?.cadence !== undefined || goal?.limit !== undefined);
  const [count, setCount] = useState(String(goal?.cadence?.count ?? goal?.limit?.max ?? ''));
  const [per, setPer] = useState<Per>(goal?.cadence?.per ?? goal?.limit?.per ?? 'week');
  const [intention, setIntention] = useState(goal?.intentionYear === year);
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const least = kind === 'limit' ? 0 : 1;
  const number = count.trim() === '' ? NaN : Number(count);
  const textError = text.trim() === '' ? 'Write a few words first.' : null;
  const countError =
    counting && !(Number.isInteger(number) && number >= least && number <= MOST_TIMES)
      ? `A whole number, ${least} to ${MOST_TIMES}.`
      : null;
  const asked = attempt > 0;

  const save = async () => {
    if (textError !== null || countError !== null) {
      setAttempt(attempt + 1);
      return;
    }
    // Another year's intention is not this editor's to clear.
    const otherYear = goal?.intentionYear !== undefined && goal.intentionYear !== year ? goal.intentionYear : null;
    const draft: GoalDraft = {
      ...(goal ? { id: goal.id } : {}),
      area,
      kind,
      text: text.trim(),
      cadence: counting && kind !== 'limit' ? { count: number, per } : null,
      limit: counting && kind === 'limit' ? { max: number, per } : null,
      intentionYear: intention ? year : otherYear,
      scope: goal?.scope ?? (deviceOnly ? 'device' : 'journal'),
    };
    if (await run(() => gateway.saveGoal(draft))) onDone();
  };

  return (
    <Editor
      label={goal ? `Edit “${goal.text}”` : `Add to ${name}`}
      failed={failed}
      attempt={attempt}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <Field label="In your own words" error={asked ? textError : null}>
        {wiring => (
          <textarea
            {...wiring}
            className="lk-field"
            rows={2}
            autoFocus
            maxLength={MAX_SENTENCE}
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>

      <PillGroup legend="This is" hint={KINDS.find(entry => entry.kind === kind)?.hint}>
        {KINDS.map(entry => (
          <Pill
            key={entry.kind}
            type="radio"
            name={`${group}-kind`}
            checked={kind === entry.kind}
            onChange={() => setKind(entry.kind)}
          >
            {entry.label}
          </Pill>
        ))}
      </PillGroup>

      <div>
        <Tick checked={counting} onChange={setCounting}>
          Put a number on it
        </Tick>
        {counting ? (
          <div className="lkd-count">
            <Field
              label={kind === 'limit' ? 'At most, how many times' : 'At least, how many times'}
              error={asked ? countError : null}
            >
              {wiring => (
                <input
                  {...wiring}
                  type="text"
                  inputMode="numeric"
                  className="lk-field"
                  value={count}
                  onChange={event => setCount(event.target.value)}
                />
              )}
            </Field>
            <PillGroup legend="In">
              <Pill type="radio" name={`${group}-per`} checked={per === 'day'} onChange={() => setPer('day')}>
                A day
              </Pill>
              <Pill type="radio" name={`${group}-per`} checked={per === 'week'} onChange={() => setPer('week')}>
                A week
              </Pill>
            </PillGroup>
          </div>
        ) : null}
        <Tick checked={intention} onChange={setIntention}>
          My intention for {year}
        </Tick>
        {goal ? null : (
          <Tick checked={deviceOnly} onChange={setDeviceOnly}>
            Keep on this device only
          </Tick>
        )}
      </div>

      {goal ? <Keeping kind="goal" record={goal} name={goal.text} always /> : null}
    </Editor>
  );
}
