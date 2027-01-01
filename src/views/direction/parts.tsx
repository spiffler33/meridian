/**
 * The small pieces every section of Direction is made of.
 *
 * They exist so the whole screen keeps one hand: the Field Journal's kicker
 * with a hairline running out from it, a quiet text action, a choice that is a
 * native radio or checkbox underneath, a field whose error belongs to it.
 */

import { Fragment, useEffect, useId, useRef, useState } from 'react';

import type { Area } from '../../direction/types';
import { AREAS, AREA_COLORS } from '../../direction/types';
import { useDirection } from './useDirection';
import { areaLabel, inOrder } from './words';

// ============================================================================
// Structure
// ============================================================================

interface SectionProps {
  title: string;
  children: React.ReactNode;
}

/** A kicker with a hairline running out from it, as on the Field Journal's paper. */
export function Section({ title, children }: SectionProps) {
  const id = useId();
  return (
    <section className="lkd-section" aria-labelledby={id}>
      <h2 id={id} className="lk-kicker lkd-head" tabIndex={-1} data-focus-home>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Something did not work. What happened, and what to do; never a colour alone. */
export function Problem({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="lk-small lkd-problem">
      {children}
    </p>
  );
}

/**
 * What just happened, said once and politely. Always in the page, empty until
 * there is something to say: a live region that arrives with its words already
 * in it is one that several screen readers never read out.
 */
export function Outcome({ children }: { children: string | null }) {
  return (
    <p role="status" className="lk-small lkd-outcome">
      {children}
    </p>
  );
}

// ============================================================================
// Areas
// ============================================================================

/** The area's fixed colour. Decoration: the name beside it is what says which area this is. */
export function Dot({ area }: { area: Area }) {
  return (
    <span
      className="lk-dot"
      aria-hidden="true"
      style={{ '--lk-dot': AREA_COLORS[area] } as React.CSSProperties}
    />
  );
}

/** Dots, each beside its area's name, in the fixed order. */
export function AreaNames({ areas }: { areas: readonly Area[] }) {
  const { snapshot } = useDirection();
  return (
    <>
      {inOrder(areas).map(area => (
        <Fragment key={area}>
          <span className="lkd-area">
            <Dot area={area} />
            {areaLabel(snapshot.profile.preferences.labels, area)}
          </span>{' '}
        </Fragment>
      ))}
    </>
  );
}

// ============================================================================
// Removing
// ============================================================================

interface RemoveProps {
  /** What would go, for the control's accessible name. */
  what: string;
  onRemove: () => void;
}

/**
 * Two taps. The second pair of controls opens with the safe one where the
 * first tap landed, so a double tap keeps the thing rather than losing it.
 */
export function Remove({ what, onRemove }: RemoveProps) {
  const [asked, setAsked] = useState(false);
  const wasAsked = useRef(false);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (wasAsked.current && !asked) first.current?.focus({ preventScroll: true });
    wasAsked.current = asked;
  }, [asked]);

  if (!asked) {
    return (
      <button
        ref={first}
        type="button"
        className="lk-link"
        aria-label={`Remove ${what}`}
        onClick={() => setAsked(true)}
      >
        Remove
      </button>
    );
  }
  return (
    <span className="lkd-asked" role="group" aria-label={`Remove ${what}?`}>
      <button type="button" className="lk-link" autoFocus onClick={() => setAsked(false)}>
        Keep it
      </button>
      <button type="button" className="lk-link" onClick={onRemove}>
        Remove for good
      </button>
    </span>
  );
}

// ============================================================================
// Fields
// ============================================================================

/**
 * The longest a name and a sentence can be. The same as the settings file's, so
 * that nothing written here is refused when it is exported and read back.
 */
export const MAX_NAME = 60;
export const MAX_SENTENCE = 500;

export interface FieldWiring {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
  'aria-label': string | undefined;
}

interface FieldProps {
  label: string;
  /** What is just above it has said the label already, so it is the field's name and is not drawn. */
  quiet?: boolean;
  hint?: React.ReactNode;
  /** Shown under the field and announced with it. */
  error?: string | null;
  /** Draws the control with this wiring spread on it. */
  children: (wiring: FieldWiring) => React.ReactNode;
}

export function Field({ label, quiet = false, hint, error, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const described = [error ? errorId : null, hint ? hintId : null].filter(part => part !== null).join(' ');
  return (
    <div className="lkd-field">
      {quiet ? null : (
        <label htmlFor={id} className="lkd-label">
          {label}
        </label>
      )}
      {children({
        id,
        'aria-describedby': described === '' ? undefined : described,
        'aria-invalid': error ? true : undefined,
        'aria-label': quiet ? label : undefined,
      })}
      {error ? <Problem id={errorId}>{error}</Problem> : null}
      {hint ? (
        <p id={hintId} className="lk-small">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

// ============================================================================
// Choices — native inputs, drawn as pills or as rows
// ============================================================================

interface PillProps {
  type: 'radio' | 'checkbox';
  /** Groups radios. */
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The accessible name, where the face shows something shorter. */
  label?: string;
  children: React.ReactNode;
}

export function Pill({ type, name, checked, onChange, label, children }: PillProps) {
  return (
    <label className="lkd-pill">
      <input
        type={type}
        name={name}
        checked={checked}
        aria-label={label}
        onChange={event => onChange(event.target.checked)}
      />
      <span className="lkd-pill-face">{children}</span>
    </label>
  );
}

interface PillGroupProps {
  legend: string;
  /** As on a `Field`. */
  quiet?: boolean;
  hint?: React.ReactNode;
  children: React.ReactNode;
}

export function PillGroup({ legend, quiet = false, hint, children }: PillGroupProps) {
  const id = useId();
  return (
    <fieldset className="lkd-field" aria-label={quiet ? legend : undefined} aria-describedby={hint ? id : undefined}>
      {quiet ? null : <legend className="lkd-label">{legend}</legend>}
      <div className="lkd-pills">{children}</div>
      {hint ? (
        <p id={id} className="lk-small">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Five toggles, one per area, each its dot and its name. */
export function AreaPills({
  legend,
  hint,
  labels,
  value,
  onChange,
}: {
  legend: string;
  hint?: React.ReactNode;
  labels: Readonly<Record<Area, string>>;
  value: readonly Area[];
  onChange: (areas: Area[]) => void;
}) {
  return (
    <PillGroup legend={legend} hint={hint}>
      {AREAS.map(area => (
        <Pill
          key={area}
          type="checkbox"
          checked={value.includes(area)}
          onChange={checked =>
            onChange(checked ? inOrder([...value, area]) : value.filter(entry => entry !== area))
          }
        >
          <Dot area={area} />
          {areaLabel(labels, area)}
        </Pill>
      ))}
    </PillGroup>
  );
}

interface TickProps {
  type?: 'radio' | 'checkbox';
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: React.ReactNode;
  children: React.ReactNode;
}

/** One line of a list of choices: a native box, the words, and optionally a quieter line under them. */
export function Tick({ type = 'checkbox', name, checked, onChange, hint, children }: TickProps) {
  const id = useId();
  return (
    <div className="lkd-tick">
      <label>
        <input
          type={type}
          name={name}
          checked={checked}
          aria-describedby={hint ? id : undefined}
          onChange={event => onChange(event.target.checked)}
        />
        <span>{children}</span>
      </label>
      {hint ? (
        <p id={id} className="lk-small">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

// ============================================================================
// An editor that opens where it was asked for
// ============================================================================

interface EditorProps {
  /** The form's accessible name. */
  label: string;
  /** The write was refused. What was typed is still here. */
  failed: boolean;
  saveLabel?: string;
  /**
   * Moves with every refused submit, so focus lands on the first field that
   * needs another look — even when it is the same one as last time.
   */
  attempt?: number;
  onSave: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}

export function Editor({
  label,
  failed,
  saveLabel = 'Save',
  attempt = 0,
  onSave,
  onCancel,
  children,
}: EditorProps) {
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (attempt > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  return (
    <form
      ref={form}
      className="lkd-editor"
      aria-label={label}
      noValidate
      onSubmit={event => {
        event.preventDefault();
        onSave();
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        // Claimed here, so the shell's Escape does not also close what is under it.
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      {children}
      {failed ? <Problem>That was not saved. What you typed is still here; try again.</Problem> : null}
      <div className="lkd-buttons">
        <button type="submit" className="lk-option lk-primary">
          {saveLabel}
        </button>
        <button type="button" className="lk-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
