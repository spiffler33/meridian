/**
 * A context, opened in place.
 *
 * What nearly every context needs is on the first page of it: a name, the days,
 * the areas, what it asks for. Everything else waits behind "More", and is
 * already open when the context uses any of it, so nothing set is ever hidden.
 *
 * Days come from date inputs and areas from toggles. The name is never read
 * for either.
 */

import { useId, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import type { Context } from '../../direction/types';
import { isDay } from './days';
import type { ContextDraft } from './gateway';
import { Keeping } from './Keeping';
import { AreaPills, Editor, Field, MAX_NAME, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';
import { WindowFields, readWindow, windowText } from './WindowFields';
import { daysWords } from './words';

const EFFECTS: { effect: Context['effect']; label: string; hint: string }[] = [
  {
    effect: 'protect',
    label: 'Protect this time',
    hint: 'Routine suggestions from elsewhere step back. Real commitments still show.',
  },
  { effect: 'emphasise', label: 'Lean toward it', hint: 'When a moment is open, this comes first.' },
  { effect: 'ease', label: 'Go easy on it', hint: 'Expect less here for a while.' },
];

interface ContextEditorProps {
  /** Absent for a new one. */
  context?: Context;
  onDone: () => void;
}

export function ContextEditor({ context, onDone }: ContextEditorProps) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const group = useId();
  const extras = useId();
  const zone = context?.zone ?? snapshot.timeZone;

  const [label, setLabel] = useState(context?.label ?? '');
  const [startDay, setStartDay] = useState(context?.startDay ?? snapshot.localDay);
  const [endDay, setEndDay] = useState(context?.endDay ?? '');
  const [areas, setAreas] = useState(context?.areas ?? []);
  const [effect, setEffect] = useState<Context['effect']>(context?.effect ?? 'protect');
  const [heading, setHeading] = useState(context?.heading ?? '');
  const [windowed, setWindowed] = useState(context?.window !== undefined);
  const [hours, setHours] = useState(() => windowText(context?.window, { start: '', end: '', days: [] }));
  const [strength, setStrength] = useState<Context['strength']>(context?.strength ?? 'soft');
  const [pinned, setPinned] = useState(context?.pinned ?? false);
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [more, setMore] = useState(
    context !== undefined &&
      (context.heading !== undefined || context.window !== undefined || context.strength === 'commitment' || context.pinned)
  );
  const [attempt, setAttempt] = useState(0);

  const read = windowed ? readWindow(hours) : null;
  const labelError = label.trim() === '' ? 'Give it a name first.' : null;
  const startError = isDay(startDay) ? null : 'Choose the day it starts.';
  const endError =
    endDay === '' ? null : !isDay(endDay) ? 'Choose a day, or leave it empty.' : endDay < startDay ? 'The last day is before the first.' : null;
  const windowError = read !== null && 'error' in read ? read.error : null;
  const asked = attempt > 0;

  const save = async () => {
    if (labelError !== null || startError !== null || endError !== null || windowError !== null) {
      // The window sits behind "More"; an error nobody can see is not an error message.
      if (windowError !== null) setMore(true);
      setAttempt(attempt + 1);
      return;
    }
    const draft: ContextDraft = {
      ...(context ? { id: context.id } : {}),
      label: label.trim(),
      heading: heading.trim() === '' ? null : heading.trim(),
      startDay,
      endDay: endDay === '' ? null : endDay,
      zone,
      areas,
      window: read !== null && 'window' in read ? read.window : null,
      effect,
      strength,
      pinned: strength === 'soft' && pinned,
      scope: context?.scope ?? (deviceOnly ? 'device' : 'journal'),
    };
    if (await run(() => gateway.saveContext(draft))) onDone();
  };

  const openEnded =
    strength === 'soft'
      ? `Leave the last day empty if you do not know it. It then fades after ${daysWords(
          snapshot.profile.preferences.openContextFadeDays
        )}, unless you say it is still true.`
      : 'Leave the last day empty if you do not know it. Being fixed, it then holds until you end it.';

  return (
    <Editor
      label={context ? `Edit ${context.label}` : 'Add a context'}
      failed={failed}
      attempt={attempt}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <Field label="Name" error={asked ? labelError : null}>
        {wiring => (
          <input
            {...wiring}
            type="text"
            className="lk-field"
            autoFocus
            autoComplete="off"
            maxLength={MAX_NAME}
            value={label}
            onChange={event => setLabel(event.target.value)}
          />
        )}
      </Field>

      <div>
        <div className="lkd-pair">
          <Field label="From" error={asked ? startError : null}>
            {wiring => (
              <input
                {...wiring}
                type="date"
                className="lk-field"
                value={startDay}
                onChange={event => setStartDay(event.target.value)}
              />
            )}
          </Field>
          <Field label="Through" error={asked ? endError : null}>
            {wiring => (
              <input
                {...wiring}
                type="date"
                className="lk-field"
                value={endDay}
                onChange={event => setEndDay(event.target.value)}
              />
            )}
          </Field>
        </div>
        <p className="lk-small lkd-under">
          {endDay === '' ? openEnded : 'The last day is included.'}
          {zone === snapshot.timeZone ? '' : ` These days are in ${zone}.`}
        </p>
      </div>

      <AreaPills
        legend="Areas"
        labels={snapshot.profile.preferences.labels}
        hint={areas.length === 0 ? 'None picked means the whole day.' : undefined}
        value={areas}
        onChange={setAreas}
      />

      <fieldset className="lkd-field">
        <legend className="lkd-label">What it asks for</legend>
        {EFFECTS.map(entry => (
          <Tick
            key={entry.effect}
            type="radio"
            name={`${group}-effect`}
            checked={effect === entry.effect}
            onChange={() => setEffect(entry.effect)}
            hint={effect === entry.effect ? entry.hint : undefined}
          >
            {entry.label}
          </Tick>
        ))}
      </fieldset>

      {more ? (
        <div id={extras} className="lkd-more">
          <Field label="Shown in the sky as" hint="Optional, in your words. Otherwise its name is used.">
            {wiring => (
              <input
                {...wiring}
                type="text"
                className="lk-field"
                autoComplete="off"
                maxLength={MAX_NAME}
                value={heading}
                onChange={event => setHeading(event.target.value)}
              />
            )}
          </Field>

          <div>
            <Tick checked={windowed} onChange={setWindowed}>
              Only part of the day
            </Tick>
            {windowed ? (
              <WindowFields
                value={hours}
                onChange={setHours}
                startLabel="From this time"
                endLabel="Until"
                error={asked ? windowError : null}
              />
            ) : null}
          </div>

          <fieldset className="lkd-field">
            <legend className="lkd-label">How firm it is</legend>
            <Tick
              type="radio"
              name={`${group}-strength`}
              checked={strength === 'soft'}
              onChange={() => setStrength('soft')}
              hint={strength === 'soft' ? 'It gives way to something stronger.' : undefined}
            >
              Soft
            </Tick>
            <Tick
              type="radio"
              name={`${group}-strength`}
              checked={strength === 'commitment'}
              onChange={() => setStrength('commitment')}
              hint={strength === 'commitment' ? 'It holds. If something else fixed clashes with it, you choose.' : undefined}
            >
              Fixed
            </Tick>
          </fieldset>

          <div>
            {strength === 'soft' ? (
              <Tick checked={pinned} onChange={setPinned}>
                Pin it above other soft contexts
              </Tick>
            ) : null}
            {context ? null : (
              <Tick checked={deviceOnly} onChange={setDeviceOnly}>
                Keep on this device only
              </Tick>
            )}
          </div>
        </div>
      ) : (
        <button type="button" className="lk-link lkd-add" aria-expanded={false} onClick={() => setMore(true)}>
          More
          <Icon name="chevron-down" />
        </button>
      )}

      {context ? <Keeping kind="context" record={context} name={context.label} always /> : null}
    </Editor>
  );
}
