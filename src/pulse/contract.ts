/**
 * Capture — the contract between the Pulse sheet and the rest of the app.
 *
 * The sheet is opened from the lake, from the Field Journal's dock, and from
 * the Pulse page. Whoever mounts it hands it these props; it owns everything
 * about getting one utterance safely onto the device — the microphone, the
 * recording, the transcript where one is genuinely available, the typed
 * alternative, and the pending note that survives a crash.
 *
 * What it never does is decide what a note MEANS. After a note is saved it can
 * show `suggestions`: structured actions the app derived from its own state
 * (the commitment currently in the sky, the five areas, the parts of a work
 * morning). They are offered, never applied; one tap accepts one, exactly
 * once. None of them is produced by reading the note's words.
 */

/** The note a suggestion is being accepted against. */
export interface CapturedNote {
  /** The saved pulse's id. */
  id: string;
  /** ISO instant of capture — the moment the owner began, not the moment it was saved. */
  at: string;
  text: string;
}

export type CaptureSuggestionKind = 'complete' | 'area' | 'morning' | 'stance' | 'context';

export interface CaptureSuggestion {
  /**
   * Stable for the proposal AND the source revision it was made against, e.g.
   * `complete:tower:<id>@<rev>`. A suggestion whose source has since changed
   * arrives with a different id, which is how a stale one is told apart.
   */
  id: string;
  kind: CaptureSuggestionKind;
  /** Display-ready: "Mark Project sign-off done", "Health", "Morning covered". */
  label: string;
  /** For `area`: the area's fixed colour, so the chip can carry its dot. */
  color?: string;
  /**
   * Accept it against the saved note. Resolves once the change is durable on
   * the device. Safe to call twice — the second call does nothing — but the
   * sheet must not rely on that: it disables the chip while one is in flight.
   */
  apply: (note: CapturedNote) => Promise<void>;
  /** Take it back. Present only where taking it back is safe. */
  undo?: (note: CapturedNote) => Promise<void>;
}

export interface PulseSheetProps {
  open: boolean;
  onClose: () => void;
  /**
   * Offered after a note is saved. Built by the caller at the moment the sheet
   * opened; the sheet does not refresh them.
   */
  suggestions: CaptureSuggestion[];
  /** "Pulse history" — the existing Pulse page. */
  onOpenHistory: () => void;
  /** Told after every durable save, so the caller can re-read what it shows. */
  onSaved?: (note: CapturedNote) => void;
}
