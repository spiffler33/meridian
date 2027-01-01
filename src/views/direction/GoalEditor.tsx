/**
 * One goal, in few controls: what it is called, and what enough is.
 *
 * Everything else a habit can be is a line that already has an answer — it is
 * important, it is asked every day, a note about it is offered and not written
 * down — and a line is opened only by somebody who wants a different one. So a
 * new habit is a name and a tap, and nothing here is a step on the way to
 * anything.
 *
 * The same editor opens in Direction, in place, and over a light's own sheet
 * (`now/GoalSheet.tsx`). What it asks to be written is worked out in
 * `goalForm.ts`, and only ever what was changed.
 */

import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Icon } from '../../components/lake/icons';
import type { HabitSources, Importance, Per } from '../../direction/habitTypes';
import type { Area, Goal } from '../../direction/types';
import { columns } from '../../now/month';
import { WEEKDAYS, areaLabel, dateWords, listWords, sentence } from './words';
import { yearOf } from './days';
import type { Enough, GoalForm } from './goalForm';
import { NEW_FORM, changesAnything, draftOf, enoughWords, formOf, hasNumber, problemsIn } from './goalForm';
import { Keeping } from './Keeping';
import { Editor, Field, MAX_NAME, MAX_SENTENCE, Pill, PillGroup, Problem, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';

// ============================================================================
// The words for each choice
// ============================================================================

const ENOUGH: { enough: Enough; label: string; hint: string }[] = [
  { enough: 'happens', label: 'Just count it', hint: 'It is noted when it happens. There is nothing to reach.' },
  { enough: 'often', label: 'So often', hint: 'A number of times, or of days.' },
  { enough: 'amount', label: 'So much', hint: 'Minutes, pages, whatever you measure it in.' },
  { enough: 'limit', label: 'No more than', hint: 'A boundary. Its circle says a day was clear.' },
  { enough: 'once', label: 'Doing it', hint: 'Doing it is the whole of it.' },
  { enough: 'words', label: 'Only words', hint: 'Kept as a sentence. Nothing is counted.' },
];

const IMPORTANCE: { importance: Importance; label: string; hint: string }[] = [
  { importance: 'essential', label: 'Essential', hint: 'It counts most toward its light.' },
  { importance: 'important', label: 'Important', hint: 'It counts toward its light.' },
  { importance: 'nice', label: 'Nice to have', hint: 'Good when there is room. It counts for a little.' },
];

const NOTES: { pulse: HabitSources['pulse']; label: string; line: string; hint: string }[] = [
  { pulse: 'off', label: 'Leave it out', line: 'not from notes', hint: 'What you say in a note does nothing here.' },
  { pulse: 'ask', label: 'Ask me', line: 'notes ask first', hint: 'A note that mentions it offers to record it.' },
  { pulse: 'direct', label: 'Write it down', line: 'notes write it down', hint: 'A note that clearly says so records it, and can be undone.' },
];

const PERIODS: { per: Per; label: string }[] = [
  { per: 'day', label: 'A day' },
  { per: 'week', label: 'A week' },
  { per: 'month', label: 'A month' },
];

const find = <T, K extends keyof T>(all: readonly T[], key: K, value: T[K]): T => all.find(one => one[key] === value) ?? all[0];

// ============================================================================
// A line that already has an answer
// ============================================================================

interface LineProps {
  label: string;
  /** What it is now. */
  value: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function Line({ label, value, open, onToggle, children }: LineProps) {
  const panel = useId();
  return (
    <div className="lkd-answer">
      <button
        type="button"
        aria-label={`${label}: ${value}`}
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={onToggle}
      >
        <span className="lkd-answer-label">{label}</span>
        <span className="lkd-answer-value">{value}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open ? (
        <div id={panel} className="lkd-answer-open">
          {children}
        </div>
      ) : null}
    </div>
  );
}

type LineName = 'words' | 'enough' | 'importance' | 'days' | 'sources' | 'aliases' | 'start' | 'old' | 'year';

// ============================================================================
// The editor
// ============================================================================

interface GoalEditorProps {
  area: Area;
  /** Absent for a new one. */
  goal?: Goal;
  /** Opened on a sentence to make a habit of it: what enough is comes up already open. */
  counting?: boolean;
  onDone: () => void;
}

export function GoalEditor({ area, goal, counting = false, onDone }: GoalEditorProps) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const group = useId();
  const { localDay, oldHabits } = snapshot;
  const { labels, weekStart } = snapshot.profile.preferences;
  const year = yearOf(localDay);

  const [form, setForm] = useState<GoalForm>(() => {
    const from = goal === undefined ? NEW_FORM : formOf(goal, year);
    return counting ? { ...from, enough: 'happens' } : from;
  });
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<readonly LineName[]>(counting ? ['enough'] : []);

  // A new one is a name. The rest already has an answer, and is there to be
  // changed by whoever goes looking for it, now or any other day.
  const [more, setMore] = useState(goal !== undefined);
  const lines = useRef<HTMLDivElement>(null);
  const showMore = () => {
    flushSync(() => setMore(true));
    lines.current?.querySelector('button')?.focus({ preventScroll: true });
  };

  const change = (part: Partial<GoalForm>) => setForm(was => ({ ...was, ...part }));
  const line = (name: LineName) => ({
    open: open.includes(name),
    onToggle: () => setOpen(was => (was.includes(name) ? was.filter(one => one !== name) : [...was, name])),
  });

  const problems = problemsIn(form);
  const shown = attempt > 0 ? problems : {};
  const { enough } = form;
  const counted = enough !== 'words';
  // The owner's sentence is a line of its own only where there is one already.
  // Anywhere else the name is all there is to say.
  const [hadWords] = useState(form.words !== '');
  const asIs = goal !== undefined && formOf(goal, year).enough === 'asIs';

  const save = async () => {
    if (Object.keys(problems).length > 0) {
      const behind: LineName[] = [
        ...(problems.count !== undefined || problems.unit !== undefined ? (['enough'] as const) : []),
        ...(problems.sources === undefined ? [] : (['sources'] as const)),
        ...(problems.aliases === undefined ? [] : (['aliases'] as const)),
        ...(problems.startDay === undefined ? [] : (['start'] as const)),
      ];
      setOpen(was => [...new Set([...was, ...behind])]);
      setAttempt(attempt + 1);
      return;
    }
    const scope = goal?.scope ?? (deviceOnly ? 'device' : 'journal');
    const draft = draftOf({ form, goal, area, year, scope });
    // Only looked at.
    if (goal !== undefined && !changesAnything(draft, goal)) onDone();
    else if (await run(() => gateway.saveGoal(draft))) onDone();
  };

  const enoughHint =
    enough === 'asIs'
      ? 'Written in your settings file. Choosing another replaces it.'
      : (enough === 'happens' || enough === 'once') && form.days.length > 0
        ? 'On each of the days it is asked.'
        : find(ENOUGH, 'enough', enough).hint;
  const fed = [form.manual ? 'my taps' : null, find(NOTES, 'pulse', form.notes).line].filter(part => part !== null);
  const weekdays = columns(weekStart);
  const dayNames = weekdays.filter(day => form.days.includes(day)).map(day => WEEKDAYS[day - 1]);
  const elsewhere = (id: string) =>
    snapshot.profile.goals.find(other => other.id !== goal?.id && other.counts?.habits?.includes(id));

  return (
    <Editor
      label={goal ? `Edit “${goal.name ?? goal.text}”` : `Add to ${areaLabel(labels, area)}`}
      failed={failed}
      attempt={attempt}
      saveLabel={goal ? 'Save' : 'Add'}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <Field
        label={hadWords ? 'Short name' : 'Name'}
        hint={hadWords ? 'What its row says. Empty says your own words.' : null}
        error={shown.name}
      >
        {wiring => (
          <input
            {...wiring}
            type="text"
            className="lk-field"
            autoFocus={!counting}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={MAX_NAME}
            value={form.name}
            onChange={event => change({ name: event.target.value })}
          />
        )}
      </Field>

      {more ? null : (
        <button type="button" className="lk-link lkd-add" onClick={showMore}>
          More about it
        </button>
      )}
      {more ? (
        <div ref={lines} className="lkd-answers">
          <Line label="Enough is" value={sentence(enoughWords(form, goal))} {...line('enough')}>
            <PillGroup quiet legend="Enough is" hint={enoughHint}>
              {asIs ? (
                <Pill type="radio" name={`${group}-enough`} checked={enough === 'asIs'} onChange={() => change({ enough: 'asIs' })}>
                  As it is
                </Pill>
              ) : null}
              {ENOUGH.map(entry => (
                <Pill
                  key={entry.enough}
                  type="radio"
                  name={`${group}-enough`}
                  checked={enough === entry.enough}
                  onChange={() => change({ enough: entry.enough })}
                >
                  {entry.label}
                </Pill>
              ))}
            </PillGroup>
            {hasNumber(enough) ? <HowMuch form={form} group={group} errors={shown} change={change} /> : null}
          </Line>

          <Line label="It is" value={find(IMPORTANCE, 'importance', form.importance).label} {...line('importance')}>
            <PillGroup quiet legend="It is" hint={find(IMPORTANCE, 'importance', form.importance).hint}>
              {IMPORTANCE.map(({ importance, label }) => (
                <Pill
                  key={importance}
                  type="radio"
                  name={`${group}-importance`}
                  checked={form.importance === importance}
                  onChange={() => change({ importance })}
                >
                  {label}
                </Pill>
              ))}
            </PillGroup>
          </Line>

          {counted ? (
            <>
              <Line
                label="Asked on"
                value={dayNames.length === 0 || dayNames.length === 7 ? 'Every day' : listWords(dayNames)}
                {...line('days')}
              >
                <PillGroup quiet legend="Asked on" hint="None chosen is every day. Any other day is a day off.">
                  {weekdays.map(day => (
                    <Pill
                      key={day}
                      type="checkbox"
                      label={WEEKDAYS[day - 1]}
                      checked={form.days.includes(day)}
                      onChange={on => change({ days: on ? [...form.days, day] : form.days.filter(one => one !== day) })}
                    >
                      {WEEKDAYS[day - 1].slice(0, 2)}
                    </Pill>
                  ))}
                </PillGroup>
              </Line>

              <Line label="Recorded by" value={sentence(fed.join(', '))} {...line('sources')}>
                <Tick checked={form.manual} onChange={manual => change({ manual })}>
                  My own taps
                </Tick>
                <PillGroup legend="When a note mentions it" hint={find(NOTES, 'pulse', form.notes).hint}>
                  {NOTES.map(({ pulse, label }) => (
                    <Pill
                      key={pulse}
                      type="radio"
                      name={`${group}-notes`}
                      checked={form.notes === pulse}
                      onChange={() => change({ notes: pulse })}
                    >
                      {label}
                    </Pill>
                  ))}
                </PillGroup>
                {shown.sources === undefined ? null : <Problem>{shown.sources}</Problem>}
              </Line>

              <Line
                label="Also called"
                value={listWords(form.aliases.split('\n').filter(name => name.trim() !== '')) || 'Nothing else'}
                {...line('aliases')}
              >
                <Field quiet label="Other names" hint="One on each line. They help a note find it." error={shown.aliases}>
                  {wiring => (
                    <textarea
                      {...wiring}
                      className="lk-field"
                      rows={2}
                      value={form.aliases}
                      onChange={event => change({ aliases: event.target.value })}
                    />
                  )}
                </Field>
              </Line>

              <Line
                label="Starts"
                value={form.startDay === '' ? 'No particular day' : sentence(dateWords(form.startDay, localDay))}
                {...line('start')}
              >
                <Field quiet label="The first day it is asked" hint="Empty asks it of every day there has been." error={shown.startDay}>
                  {wiring => (
                    <input
                      {...wiring}
                      type="date"
                      className="lk-field"
                      value={form.startDay}
                      onChange={event => change({ startDay: event.target.value })}
                    />
                  )}
                </Field>
              </Line>

              {oldHabits.length === 0 ? null : (
                <Line
                  label="Old checklist"
                  value={
                    listWords(oldHabits.filter(({ id }) => form.oldHabits.includes(id)).map(({ label }) => label)) || 'Not counted here'
                  }
                  {...line('old')}
                >
                  <fieldset className="lkd-field">
                    <legend className="lkd-label">Also count the ticks of</legend>
                    {oldHabits.map(({ id, label }) => {
                      const other = elsewhere(id);
                      return (
                        <Tick
                          key={id}
                          checked={form.oldHabits.includes(id)}
                          hint={other === undefined ? undefined : `“${other.name ?? other.text}” counts them too.`}
                          onChange={on =>
                            change({ oldHabits: on ? [...form.oldHabits, id] : form.oldHabits.filter(one => one !== id) })
                          }
                        >
                          {label}
                        </Tick>
                      );
                    })}
                  </fieldset>
                </Line>
              )}
            </>
          ) : null}

          <Line
            label="In your own words"
            value={form.words.trim() === '' ? 'The name says it' : form.words.trim()}
            {...line('words')}
          >
            <Field quiet label="In your own words">
              {wiring => (
                <textarea
                  {...wiring}
                  className="lk-field"
                  rows={2}
                  maxLength={MAX_SENTENCE}
                  value={form.words}
                  onChange={event => change({ words: event.target.value })}
                />
              )}
            </Field>
            <Tick checked={form.intention} onChange={intention => change({ intention })}>
              My intention for {year}
            </Tick>
          </Line>

          <Line
            label="Kept"
            value={(goal?.scope ?? (deviceOnly ? 'device' : 'journal')) === 'device' ? 'On this device only' : 'On all my devices'}
            {...line('year')}
          >
            {goal ? (
              <Keeping kind="goal" record={goal} name={goal.name ?? goal.text} always />
            ) : (
              <Tick checked={deviceOnly} onChange={setDeviceOnly}>
                Keep on this device only
              </Tick>
            )}
          </Line>
        </div>
      ) : null}
    </Editor>
  );
}

// ============================================================================
// A number, and what it is a number of
// ============================================================================

interface HowMuchProps {
  form: GoalForm;
  group: string;
  errors: { count?: string; unit?: string };
  change: (part: Partial<GoalForm>) => void;
}

function HowMuch({ form, group, errors, change }: HowMuchProps) {
  const { enough, bound, count, counted, per, unit } = form;
  const ceiling = enough === 'limit' || (enough === 'amount' && bound === 'most');
  const choice = (key: string, checked: boolean, part: Partial<GoalForm>, label: string) => (
    <Pill key={label} type="radio" name={`${group}-${key}`} checked={checked} onChange={() => change(part)}>
      {label}
    </Pill>
  );
  return (
    <>
      {enough === 'amount' ? (
        <PillGroup legend="It is enough at">
          {choice('bound', bound === 'least', { bound: 'least' }, 'At least')}
          {choice('bound', bound === 'most', { bound: 'most' }, 'At most')}
        </PillGroup>
      ) : null}
      <div className="lkd-count">
        <Field label={ceiling ? 'At most' : 'At least'} error={errors.count}>
          {wiring => (
            <input
              {...wiring}
              type="text"
              inputMode={enough === 'amount' ? 'decimal' : 'numeric'}
              className="lk-field"
              autoComplete="off"
              value={count}
              onChange={event => change({ count: event.target.value })}
            />
          )}
        </Field>
        {enough === 'amount' ? (
          <Field label="Of what" error={errors.unit}>
            {wiring => (
              <input
                {...wiring}
                type="text"
                className="lk-field"
                autoComplete="off"
                autoCapitalize="none"
                placeholder="minutes"
                value={unit}
                onChange={event => change({ unit: event.target.value })}
              />
            )}
          </Field>
        ) : per === 'day' ? null : (
          <PillGroup legend="Counted in">
            {choice('counted', counted === 'times', { counted: 'times' }, 'Times')}
            {choice('counted', counted === 'days', { counted: 'days' }, 'Days')}
          </PillGroup>
        )}
      </div>
      <PillGroup legend="In">{PERIODS.map(entry => choice('per', per === entry.per, { per: entry.per }, entry.label))}</PillGroup>
      {ceiling ? (
        <Tick
          checked={form.holds}
          hint="Only if you want it to. It lifts by itself when the time it is counted over is done."
          onChange={holds => change({ holds })}
        >
          Gone over, it dims its light
        </Tick>
      ) : null}
    </>
  );
}
