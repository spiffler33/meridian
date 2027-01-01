/**
 * What can be done with the note just saved, one tap each.
 *
 * Offered, never applied. The caller built these from the app's own state — the
 * thing currently in the sky, the five areas — and not one of them comes from
 * reading the note. The note is already saved when this appears, so ignoring
 * all of it is a complete answer.
 *
 * Each is accepted at most once. The lock is taken the instant of the tap, in a
 * ref rather than in state, because the second tap of a double tap arrives
 * before the render that would have disabled the button.
 *
 * Where something else is reading the note, or has, these are the way to do it
 * by hand and are put away behind one control. This component does that itself
 * because only it knows what was accepted: an undo must never be somewhere
 * there is no longer a way to.
 */

import { useId, useRef, useState } from 'react';

import { Icon } from '../components/lake/icons';
import type { CapturedNote, CaptureSuggestion } from './contract';

type Standing = 'offered' | 'working' | 'applied' | 'failed';

/** The one that closes something out leads, then the areas, then the rest. Otherwise the caller's order. */
function arrange(suggestions: readonly CaptureSuggestion[]): {
  lead: CaptureSuggestion[];
  areas: CaptureSuggestion[];
  rest: CaptureSuggestion[];
} {
  return {
    lead: suggestions.filter((one) => one.kind === 'complete'),
    areas: suggestions.filter((one) => one.kind === 'area'),
    rest: suggestions.filter((one) => one.kind !== 'complete' && one.kind !== 'area'),
  };
}

export function Suggestions({
  suggestions,
  note,
  away = false,
}: {
  suggestions: readonly CaptureSuggestion[];
  note: CapturedNote;
  /** Put away behind a control of its own, rather than on the sheet at once. */
  away?: boolean;
}) {
  const [asked, setAsked] = useState(false);
  const id = useId();
  const [standing, setStanding] = useState<Readonly<Record<string, Standing>>>({});
  // Accepted ones stay on screen with their undo even if the caller, having
  // been told about the change, stops offering them.
  const [accepted, setAccepted] = useState<readonly CaptureSuggestion[]>([]);
  const busy = useRef(new Set<string>());

  async function run(suggestion: CaptureSuggestion, work: () => Promise<void>, after: Standing) {
    if (busy.current.has(suggestion.id)) return;
    busy.current.add(suggestion.id);
    setStanding((previous) => ({ ...previous, [suggestion.id]: 'working' }));
    try {
      await work();
      if (after === 'applied') {
        setAccepted((previous) => [...previous.filter((one) => one.id !== suggestion.id), suggestion]);
      } else {
        setAccepted((previous) => previous.filter((one) => one.id !== suggestion.id));
      }
      setStanding((previous) => ({ ...previous, [suggestion.id]: after }));
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to act on a capture suggestion:', error);
      // Back to where it was: an accept that failed was not accepted, and an
      // undo that failed left it applied.
      setStanding((previous) => ({ ...previous, [suggestion.id]: after === 'applied' ? 'failed' : 'applied' }));
    } finally {
      busy.current.delete(suggestion.id);
    }
  }

  const accept = (suggestion: CaptureSuggestion) => {
    const now = standing[suggestion.id] ?? 'offered';
    if (now === 'applied' || now === 'working') return;
    void run(suggestion, () => suggestion.apply(note), 'applied');
  };

  const takeBack = (suggestion: CaptureSuggestion) => {
    const { undo } = suggestion;
    if (undo === undefined || standing[suggestion.id] !== 'applied') return;
    void run(suggestion, () => undo(note), 'offered');
  };

  const offered = suggestions.filter((one) => !accepted.some((kept) => kept.id === one.id));
  const { lead, areas, rest } = arrange([...accepted, ...offered].sort(bySuggestedOrder(suggestions)));
  if (lead.length + areas.length + rest.length === 0) return null;

  const failed = [...lead, ...areas, ...rest].filter((one) => standing[one.id] === 'failed');

  const chip = (suggestion: CaptureSuggestion, primary: boolean) => {
    const now = standing[suggestion.id] ?? 'offered';
    if (now === 'applied') {
      return (
        <span key={suggestion.id} className={primary ? 'pc-applied pc-applied-lead' : 'pc-applied'}>
          <Icon name="check" size="1.1em" />
          <span>{suggestion.label}</span>
          {suggestion.undo ? (
            <button
              type="button"
              className="lk-link"
              aria-label={`Undo ${suggestion.label}`}
              onClick={() => takeBack(suggestion)}
            >
              Undo
            </button>
          ) : null}
        </span>
      );
    }
    return (
      <button
        key={suggestion.id}
        type="button"
        className={primary ? 'lk-option pc-lead' : 'pc-chip'}
        disabled={now === 'working'}
        onClick={() => accept(suggestion)}
      >
        {suggestion.kind === 'area' ? (
          <span
            className="lk-dot"
            aria-hidden="true"
            style={{ '--lk-dot': suggestion.color } as React.CSSProperties}
          />
        ) : null}
        {suggestion.label}
      </button>
    );
  };

  return (
    <>
      {away ? (
        <button type="button" className="lk-link pc-by-hand" aria-expanded={asked} aria-controls={id} onClick={() => setAsked(!asked)}>
          Choose by hand
        </button>
      ) : null}
      {/* The same element either way, so being put away loses neither a tap nor the focus. */}
      <div role="group" id={id} aria-label="What this note can change" className="pc-suggestions" hidden={away && !asked}>
        {lead.map((one) => chip(one, true))}
        {areas.length + rest.length > 0 ? (
          <div className="pc-chips">{[...areas, ...rest].map((one) => chip(one, false))}</div>
        ) : null}
        {failed.length > 0 ? (
          <p className="lk-small pc-line" role="alert">
            {failed.map((one) => one.label).join(', ')}: not applied, and nothing changed. Tap to try again.
          </p>
        ) : null}
      </div>
    </>
  );
}

/** Keep the order they were offered in; one the caller has since dropped keeps its place at the end. */
function bySuggestedOrder(
  suggestions: readonly CaptureSuggestion[]
): (a: CaptureSuggestion, b: CaptureSuggestion) => number {
  const at = new Map(suggestions.map((one, index) => [one.id, index] as const));
  return (a, b) => (at.get(a.id) ?? suggestions.length) - (at.get(b.id) ?? suggestions.length);
}
