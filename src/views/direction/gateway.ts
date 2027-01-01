/**
 * What the Direction screen needs from the rest of the app, and nothing more.
 *
 * The screen imports no store, no service, no clock and no projection. It is
 * handed one of these, which is what lets the same screen run against the
 * in-memory fake (`fakeGateway.ts`), a test and the live wiring without knowing
 * which. Everything here is written in the domain types of `direction/types`.
 *
 * Four rules hold for every method:
 *
 *   - **A resolved write is durable on this device**, and the next `load()`
 *     already tells the truth about it. The screen re-loads after each one.
 *   - **A rejected write wrote nothing.** The screen says so in its own words
 *     and never shows `error.message`, so a reason can be thrown freely without
 *     a token, a path or a stack reaching the interface. The two previews are
 *     the exception and the reason they return their error instead: that text
 *     is meant to be read, and is shown exactly as given.
 *   - **Nothing is inferred from words.** Areas come from toggles, dates from
 *     date inputs, kinds from choices. Labels, sentences and notes are stored
 *     as typed and never parsed.
 *   - **Dates go in as local days and a zone.** The service computes instants;
 *     `endDay` is always the LAST day included, so "through Monday" is that
 *     Monday.
 */

import type { HabitSources, Importance, Per, Unit } from '../../direction/habitTypes';
import type {
  Area,
  Context,
  DayWindow,
  Goal,
  LightState,
  Profile,
  Provenance,
  Scope,
  Stance,
  WorkMorning,
} from '../../direction/types';

// ============================================================================
// What the screen draws
// ============================================================================

/** One context acting on this moment. */
export interface Influence {
  /** Always the id of a context in `profile.contexts`. */
  contextId: string;
  label: string;
  /** The last included local day, `YYYY-MM-DD`, or null when it is open-ended. The screen words it. */
  through: string | null;
  source: Provenance['source'];
}

/** The work-morning lens as it stands today. */
export interface MorningState {
  /** Now is inside the window, on one of its days. Outside it the screen offers no chips at all. */
  inWindow: boolean;
  /** Part ids covered today, however that is known; `all` when one report covered the whole morning. */
  covered: string[];
  /** Today's explicit reports, so each can be taken back. `part` is a part id or `all`. */
  reports: { id: string; part: string }[];
}

/** Everything one paint of the screen needs, read together so no two parts of it can disagree. */
export interface DirectionSnapshot {
  nowMs: number;
  /** The zone every local day below is in. */
  timeZone: string;
  /** Today, `YYYY-MM-DD` in that zone. */
  localDay: string;
  /**
   * Device and journal merged. Ended contexts are included: the screen shows
   * the recent ones, so that ending something is never the last chance to
   * change one's mind.
   */
  profile: Profile;
  /**
   * The direction in the sky right now, already worded by the projection.
   * `reason` is the answer to "Why now?" and is shown under that heading,
   * before the influences. The screen adds nothing to it and never contradicts it.
   */
  heading: { title: string; detail: string | null; reason: string | null };
  /** Contexts influencing this moment, strongest first. */
  influences: Influence[];
  /** `words` is the state in words, e.g. from `LIGHT_STATE_WORDS`. Always all five. */
  lights: Record<Area, { state: LightState; words: string }>;
  /** Null when no work-morning lens is on. Its configuration is in `profile.preferences.workMorning`. */
  morning: MorningState | null;
  /** The last import can still be taken back exactly. */
  canUndoImport: boolean;
  /**
   * Habits of the old checklist that have ticks in them, by name. Empty for
   * anybody who never had one. A goal counts the ticks of the ones it names.
   */
  oldHabits: readonly { id: string; label: string }[];
  /** False until an exchange implementation is wired; the assistant section then says so plainly. */
  exchangeReady: boolean;
}

// ============================================================================
// What the forms collect
// ============================================================================

/**
 * A goal as the editor leaves it. `null` clears an optional part, and a part
 * that is not mentioned stays as it was, as do the ones that have no place here
 * at all (`window`, `active`, and what else a goal `counts`).
 */
export interface GoalDraft {
  /** Absent on a new goal. */
  id?: string;
  area: Area;
  kind: Goal['kind'];
  /** The owner's own sentence: trimmed, never empty, never parsed. */
  text: string;
  /** "At least". Never on a limit. A `unit` of null is a number of times, and one left out is unchanged. */
  cadence?: { count: number; per: Per; unit?: Unit | null } | null;
  /** "At most". Only on a limit. `max` may be 0: none at all. */
  limit?: { max: number; per: Per; unit?: Unit | null; cap?: number | null } | null;
  /** What one day has to come to. */
  measure?: NonNullable<Goal['measure']> | null;
  /** Doing it is the whole of it. */
  outcome?: true | null;
  /** What its row calls it. */
  name?: string | null;
  importance?: Importance;
  /** ISO weekdays it is asked on; null is every day. */
  days?: number[] | null;
  sources?: HabitSources | null;
  /** Other names it goes by, for reading notes. Never matched here. */
  aliases?: string[];
  startDay?: string | null;
  /** Every old checklist habit whose ticks count toward it: the whole list. */
  oldHabits?: string[];
  /** The year it is the area's intention for, or null. */
  intentionYear?: number | null;
  scope: Scope;
}

/**
 * A context as the editor leaves it. `null` clears an optional part.
 *
 * Saving is an explicit affirmation: an open-ended context starts fading again
 * from the moment it is saved.
 */
export interface ContextDraft {
  /** Absent on a new context. */
  id?: string;
  /** Trimmed, never empty. */
  label: string;
  heading: string | null;
  /** `YYYY-MM-DD` in `zone`. */
  startDay: string;
  /** The LAST included day, on or after `startDay`; null = open-ended. */
  endDay: string | null;
  /** The zone the days were chosen in: the snapshot's on a new context, its own on an existing one. */
  zone: string;
  /** Empty = the whole day. */
  areas: Area[];
  /** `endMin` is after `startMin` and at most 1440. `days` is absent for every day. */
  window: DayWindow | null;
  effect: Context['effect'];
  strength: Context['strength'];
  pinned: boolean;
  scope: Scope;
}

/** One explicit report from the owner. It carries a stance, or a part of the morning; never neither. */
export interface ReportInput {
  areas: Area[];
  stance?: Stance;
  /** A `MorningPart` id, or `all` for the whole morning in one. */
  morningPart?: string;
  /** The owner's words, when they gave any. */
  note?: string;
}

// ============================================================================
// The settings file
// ============================================================================

/** One setting the file would change. */
export interface SettingChange {
  /** Which setting, named the way the owner would find it in the file. */
  path: string;
  /** What it is now, ready to read. Null when it is not set. */
  before: string | null;
  /** What the file makes it, ready to read. Null when the file clears it. */
  after: string | null;
}

export type ImportPreview =
  /** Shown exactly as given. Nothing was read into the app and nothing will be. */
  | { ok: false; error: string }
  | {
      ok: true;
      /** Names this preview, so what is applied is what was shown. */
      token: string;
      /** What the file would do in each of the two places it can be kept. They are not the same. */
      places: Record<Scope, ImportPlace>;
      /** The place to open on: the journal where some of what would change already lives there. */
      opensOn: Scope;
      /** What the file holds, in goals. */
      holds: { goals: number; habits: number; intentions: number };
      /**
       * Goals that are here and that the file does not mention, by name, when it
       * holds goals at all. Whether one is the same as one in the file under
       * another id is the owner's to see: nothing here can know it.
       */
      unmentioned: string[];
      /** Fields the file had and this build does not read. Never applied. */
      ignored: string[];
    };

/** What keeping a file in one place would do. */
export interface ImportPlace {
  /** ONLY what would change, and nothing that would not. Empty when the file says nothing new there. */
  changes: SettingChange[];
  /**
   * What the file says otherwise and this place cannot take, by name: the
   * journal already holds it, and the journal's copy is the one that counts.
   */
  keptInJournal: string[];
  /** Of the file's goals: new there, already there and changing, and left to the journal. */
  goals: { added: number; changed: number; kept: number };
}

/** What an import did. */
export interface ImportOutcome {
  /** By name, whatever was left as it is in the journal. Empty when all of it landed. */
  keptInJournal: string[];
}

// ============================================================================
// The assistant
// ============================================================================

export type HandoffRange = 'day' | 'week';

export interface HandoffLine {
  id: string;
  /** Exactly what would be shared for this line. */
  text: string;
  /** Whether it starts in. The owner can take any line out, or put it back. */
  included: boolean;
}

export interface HandoffDraft {
  lines: HandoffLine[];
  /** A suggested question, or an empty string. The owner's to change or clear. */
  question: string;
}

/** What really happened, as far as the platform tells. There is deliberately no "sent". */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/**
 *  - `new`       — not seen before;
 *  - `cancelled` — the assistant withdrew something, or this was withdrawn before;
 *  - `ambiguous` — it fits more than one thing here; `detail` names the choice accepting it makes;
 *  - `duplicate` — already accepted;
 *  - `stale`     — older than what is already here;
 *  - `expired`   — past its own expiry;
 *  - `echo`      — Meridian's own words, come back;
 *  - `unreadable` — an entry of the pasted list that is not a valid exchange
 *    item. `detail` says which field and which rule, never the value. One bad
 *    entry does not lose the others.
 */
export type InboundVerdict =
  | 'new'
  | 'duplicate'
  | 'stale'
  | 'expired'
  | 'echo'
  | 'cancelled'
  | 'ambiguous'
  | 'unreadable';

export interface InboundItem {
  /** Unique within its preview: it is what the owner's tick names. */
  id: string;
  /** What it is, ready to read. */
  summary: string;
  verdict: InboundVerdict;
  /** One line more: the date it is about, what it would change, the choice it asks for. */
  detail: string | null;
  /**
   * Whether accepting it would do anything. The service knows; the screen only
   * adds that a duplicate, a stale, an expired, an echoed and an unreadable
   * item can never be ticked, whatever this says.
   */
  acceptable: boolean;
}

export type InboundPreview =
  /** Shown exactly as given. */
  | { ok: false; error: string }
  | { ok: true; token: string; items: InboundItem[] };

// ============================================================================
// The gateway
// ============================================================================

export interface DirectionGateway {
  /** Local only: it never waits on the network. */
  load(): Promise<DirectionSnapshot>;
  /**
   * Told when something changed: another surface, a sync, one of these writes.
   * The screen re-loads. It also re-loads by itself on the minute and on
   * coming back to the foreground, so a clock needs no announcement. Returns
   * the unsubscribe.
   */
  subscribe(listener: () => void): () => void;

  // ── Areas ────────────────────────────────────────────────────────────────

  /** An empty label returns the area to its default name. Identity and colour never move. */
  rename(area: Area, label: string): Promise<void>;
  /** Creates when `id` is absent, else updates. */
  saveGoal(draft: GoalDraft): Promise<void>;
  removeGoal(id: string): Promise<void>;

  // ── Contexts ─────────────────────────────────────────────────────────────

  /** Creates when `id` is absent, else updates. The service computes the instants. */
  saveContext(draft: ContextDraft): Promise<void>;
  endContext(id: string): Promise<void>;
  /** Undo of an end: the context is exactly what it was before. */
  reviveContext(id: string): Promise<void>;
  /** "Still true", for an open-ended context. It starts fading again from now. */
  affirmContext(id: string): Promise<void>;
  removeContext(id: string): Promise<void>;
  /** The review horizon: how many local days an open-ended soft context lasts after it was last affirmed. */
  saveFadeDays(days: number): Promise<void>;

  // ── The work morning ─────────────────────────────────────────────────────

  /** `enabled: false` turns the lens off and keeps what was set up. `null` forgets it. */
  saveWorkMorning(value: WorkMorning | null): Promise<void>;

  // ── Reports ──────────────────────────────────────────────────────────────

  /** An explicit report from the owner. Returns its id so it can be taken back. */
  report(input: ReportInput): Promise<string>;
  retractReport(id: string): Promise<void>;

  // ── Where a record lives ─────────────────────────────────────────────────

  /** Move a goal or a context between this device and the journal. Its id does not change. */
  keep(kind: 'goal' | 'context', id: string, scope: Scope): Promise<void>;

  // ── The settings file ────────────────────────────────────────────────────

  /** Validates and compares. Writes nothing, whatever the text is. */
  previewImport(text: string): Promise<ImportPreview>;
  /** Applies exactly the preview the token names. Rejects when that preview no longer holds. */
  applyImport(token: string, scope: Scope): Promise<ImportOutcome>;
  /** Takes the last import back exactly. False when it no longer can. */
  undoImport(): Promise<boolean>;
  /** The settings as JSON. Never a token, a key or any other secret. */
  exportSettings(): Promise<string>;

  // ── The assistant ────────────────────────────────────────────────────────

  /** What a summary would say. Shares nothing. */
  buildHandoff(range: HandoffRange): Promise<HandoffDraft>;
  /**
   * The native share sheet, or the clipboard. The screen calls this
   * synchronously from the owner's tap, because a share sheet will not open
   * without one: do not await anything before `navigator.share`.
   */
  shareHandoff(text: string): Promise<ShareOutcome>;
  /** Validates and judges. Writes nothing. */
  previewInbound(text: string): Promise<InboundPreview>;
  /** Accepts exactly these items of that preview. Accepting one twice does nothing more. */
  applyInbound(token: string, acceptedIds: string[]): Promise<void>;
}
