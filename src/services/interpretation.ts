/**
 * From a saved note to what it changes: when it is read, and what is done with
 * the answer.
 *
 * The note comes first and owes nothing to any of this. `pulse/save.ts` has
 * written it down, under the id and the instant it was begun with, before
 * anything here is called, and a note that is never read is a finished note.
 *
 * ── What may be sent, and when ─────────────────────────────────────────────
 *
 * Reading sends the owner's words off the device and can be charged for, so the
 * rules are the ones a recording and the coder already live under:
 *
 *   1. Off until the owner switches a provider on. With none chosen nothing is
 *      sent, and not even a key is looked at.
 *   2. Only for a note the owner has just saved on this device with their own
 *      hand, and for their own tap: on "try again", or on one line of the Pulse
 *      page to have that line read. That is in the capture sheet, and on the
 *      Pulse page, where a line can also be typed or corrected
 *      (`pulse/readingActs.ts`, and nothing else calls `read`). Not on opening
 *      the app, not on a reload, not on a sync, not for a note another device
 *      made, and never over history: there is no loop over stored notes anywhere
 *      in this file.
 *   3. One request for one wording. A second call while the first is out joins
 *      it, and a second call after it has answered gets the same answer.
 *   4. No automatic retry, of anything, for any reason. A failure says which
 *      kind it was and leaves one control.
 *   5. An answer about words that have since changed, or about a note that has
 *      gone, changes nothing. That is asked when the answer arrives, in the same
 *      turn as the write it would lead to, whatever order answers come in.
 *   6. Nothing is made up when a provider fails. The note stays as it is and
 *      the way to do it by hand is still there.
 *
 * The coder (`coder.ts`) is a separate thing for a separate purpose and is not
 * touched: nothing here codes a pulse, and no coding is redone for it.
 *
 * ── What is done with the answer ───────────────────────────────────────────
 *
 * Facts reach the rest of the app through `NoteFactsPort` and no other way, and
 * always as the WHOLE of what one note says. That is what makes a retry, a
 * replay and a correction safe: the set is replaced under the note's own
 * identity, so nothing can be added twice, and nothing anybody else asserted is
 * ever in it. Every change starts from what is recorded now and not from what
 * the sheet remembers, because a line can be taken back on the habit's own
 * sheet while this one is open.
 */

import type { DayStatus, HabitDay, Observation } from '../direction/habitTypes';
import type { Area } from '../direction/types';
import { daysAskedAbout, isWelcome, planEffects } from '../interpret/effects';
import type { Effects, HabitEffect, Standing } from '../interpret/effects';
import { askAbout } from '../interpret/request';
import type { Asked } from '../interpret/request';
import { revisionOf } from '../interpret/revision';
import { validateReply } from '../interpret/validate';
import { queued } from '../lib/async';
import type { HabitsPort, NoteFact, NoteFactsPort } from '../now/habitPorts';
import { rippleArea, stillArea } from '../now/ripple';
import type { CapturedNote, Mark, NoteRead, NoteReader, Understood, Unread } from '../pulse/contract';
import { ledgerCoding } from './pulseAnalysis';
import { announceCaptureChanged } from '../pulse/changes';
import { scheduleFlush } from '../lib/sync';
import { enrichPulse, getPulses, onPulseGone } from './data';
import { getProfile } from './direction';
import { carryOut, coveredMornings, openCommitments } from './interpretationProposals';
import { liveHabits } from './habits';
import { noteReading } from './interpretationProviders';

export interface NoteReaderDeps {
  /** Where what a note says is recorded. */
  facts: NoteFactsPort;
  /** What stands for a habit on a day, and the owner's own two corrections of it. */
  habits: Pick<HabitsPort, 'month' | 'check' | 'retract'>;
  /** Resolves once `habits` can answer. Until it can, a day that is checked off looks like one nothing is known about. */
  ready?: () => Promise<void>;
  /**
   * The lake's one acknowledgement of something newly done, and the way to call
   * it back. Asked for only after the write that made it so. `what` names the
   * thing, so that calling back one leaves the others.
   */
  ripple?: { start: (area: Area, what: string) => void; still: (area: Area, what: string) => void };
}

export interface LiveNoteReader extends NoteReader {
  /** Stop listening for lines that go away. */
  dispose: () => void;
}

/** Thrown when the note a control belongs to is not there any more, or says something else. */
class NoteChanged extends Error {
  constructor() {
    super('the note has changed, so nothing was recorded from it');
  }
}

/** What is recorded, as what would record it again. An excused day is never a note's to say. */
function factsIn(observations: readonly Observation[]): NoteFact[] {
  return observations.flatMap(({ goalId, day, state, times, amount, wording, sameAs }) => {
    if (state === 'excused') return [];
    const fact: NoteFact = { goalId, day, state };
    if (times !== undefined) fact.times = times;
    if (amount !== undefined) fact.amount = amount;
    if (wording !== undefined) fact.wording = wording;
    if (sameAs !== undefined) fact.sameAs = sameAs;
    return [fact];
  });
}

/** Everything but what these lines are about. */
function without(facts: readonly NoteFact[], effects: readonly HabitEffect[]): NoteFact[] {
  return facts.filter((fact) => !effects.some((effect) => effect.goalId === fact.goalId && effect.days.includes(fact.day)));
}

const MONTH_LENGTH = 7;

export function createNoteReader({ facts, habits, ready, ripple }: NoteReaderDeps): LiveNoteReader {
  /**
   * Everything that decides and then writes runs one at a time. Whether a note
   * still stands is asked inside the turn that writes for it, so a line deleted
   * while its answer was being taken in is followed by the turn that takes back
   * whatever that answer recorded.
   */
  const inTurn = queued();

  /** One entry for each wording that was sent: out, or answered. One that came to nothing is not kept. */
  const sent = new Map<string, Promise<NoteRead>>();
  /** The way to call back what is out for a note that has gone. */
  const out = new Map<string, AbortController>();

  /** The revision of a note's words as they are on this device now, or null when it is not here. */
  async function standing(id: string): Promise<string | null> {
    const row = (await getPulses()).find((pulse) => pulse.id === id);
    return row === undefined ? null : revisionOf(row.text);
  }

  const identityOf = (note: CapturedNote) => ({
    pulseId: note.id,
    revision: revisionOf(note.text),
    atMs: Date.parse(note.at),
  });

  // ── Asking ───────────────────────────────────────────────────────────────

  function read(note: CapturedNote): Promise<NoteRead> {
    const wording = `${note.id} ${revisionOf(note.text)}`;
    const known = sent.get(wording);
    if (known !== undefined) return known;
    // In a queue of its own. Nothing waits behind it, and while it runs it
    // counts as work in hand: a new build reloading the page now would throw
    // away an answer that has been paid for.
    const attempt = queued()(() => readOnce(note)).catch((error: unknown): NoteRead => {
      if (import.meta.env.DEV) console.error('Failed to read a note:', error);
      return { read: false, why: 'failed' };
    });
    sent.set(wording, attempt);
    void attempt.then((came) => {
      // Came to nothing, so the owner's own tap may ask again.
      if (!came.read) sent.delete(wording);
    });
    return attempt;
  }

  async function readOnce(note: CapturedNote): Promise<NoteRead> {
    const by = await noteReading();
    if (by === null) return { read: false, why: 'off' };
    const profile = await getProfile();
    const asked = askAbout(note, profile);
    if (asked === null) return { read: false, why: 'too-long' };
    // Before anything is sent: an answer that could not be weighed against what
    // is already on record would be paid for and thrown away.
    await ready?.();
    // Corrected or deleted before it was even sent. Nothing is paid to learn that.
    if ((await standing(note.id)) !== asked.request.revision) return { read: false, why: 'changed' };

    const control = new AbortController();
    out.set(note.id, control);
    const answer = await by.read(asked.request, control.signal).finally(() => {
      if (out.get(note.id) === control) out.delete(note.id);
    });
    if (!answer.answered) return { read: false, why: answer.why === 'abandoned' ? 'changed' : answer.why };
    return inTurn(() => take(note, asked, answer.reply, { by: by.label, labels: profile.preferences.labels }));
  }

  // ── Taking an answer in ──────────────────────────────────────────────────

  /** What stands on every day the answer is about, asked a month at a time. */
  function standingOn(days: readonly { goalId: string; day: string }[]): Standing[] {
    const months = new Map<string, ReadonlyMap<string, HabitDay>>();
    return days.flatMap(({ goalId, day }) => {
      const key = `${goalId} ${day.slice(0, MONTH_LENGTH)}`;
      let month = months.get(key);
      if (month === undefined) {
        const found = habits.month(goalId, day.slice(0, MONTH_LENGTH));
        month = new Map((found?.days ?? []).map((one) => [one.day, one]));
        months.set(key, month);
      }
      const known = month.get(day);
      return known === undefined ? [] : [{ goalId, day: known }];
    });
  }

  /** How each of these lines stands, as the habit's own sheet would show its days. */
  function marksOn(effects: readonly HabitEffect[]): Record<string, Mark> {
    const stands = new Map(
      standingOn(effects.flatMap(({ goalId, days }) => days.map((day) => ({ goalId, day })))).map(
        ({ goalId, day }) => [`${goalId} ${day.day}`, day.status] as const
      )
    );
    const all = ({ goalId, days }: HabitEffect, status: DayStatus) => days.every((day) => stands.get(`${goalId} ${day}`) === status);
    return Object.fromEntries(
      effects.map((effect): [string, Mark] => {
        if (effect.counted === 'ceiling') return [effect.id, all(effect, 'missed') ? 'check' : 'noted'];
        if (all(effect, 'confirmed')) return [effect.id, 'check'];
        return [effect.id, effect.state === 'missed' ? 'miss' : 'noted'];
      })
    );
  }

  async function take(
    note: CapturedNote,
    { request, goals }: Asked,
    reply: unknown,
    shown: Pick<Understood, 'by' | 'labels'>
  ): Promise<NoteRead> {
    const [covered, commitments] = await Promise.all([coveredMornings(), openCommitments(Date.now(), request.zone)]);
    // Last, with nothing but the write after it: whether these are still the
    // note's words is worth knowing only now.
    const answer = validateReply(reply, request, await standing(note.id));
    if (!answer.ok) {
      const why: Unread = answer.why === 'gone' || answer.why === 'stale' ? 'changed' : 'unusable';
      return { read: false, why };
    }
    const coding = ledgerCoding(reply, note.at);
    if (coding) {
      try {
        await enrichPulse(note.id, coding, 'codingOnly', note.text);
        scheduleFlush();
        announceCaptureChanged();
      } catch {
        // A ledger write must never cause another paid reading.
      }
      if (await standing(note.id) !== request.revision) return {read:false, why:'changed'};
    }
    const { interpretation, refused } = answer;
    const effects = planEffects({
      interpretation,
      refused,
      goals,
      standing: standingOn(daysAskedAbout(interpretation)),
      parts: request.morning,
      covered,
      commitments,
    });
    const stored = await recordClear(note, effects);
    const marks = stored ? marksOn(effects.recorded) : {};
    acknowledge(effects.recorded, marks);
    return { read: true, ...shown, zone: request.zone, effects, stored, marks };
  }

  /**
   * Record what is clear, for habits that are opted in. False when this device
   * would not store it.
   *
   * Also when nothing is: a note that has been read and held nothing for any
   * habit is itself something to know. From then on it is this reading that
   * speaks for the note, and not whatever an older pass once tagged it with.
   */
  async function recordClear(note: CapturedNote, { recorded }: Effects): Promise<boolean> {
    try {
      const kept = without(factsIn(facts.recordedFrom(note.id)), recorded);
      await facts.applyFromNote(identityOf(note), [...kept, ...recorded.flatMap((effect) => effect.facts)]);
      return true;
    } catch (error) {
      if (import.meta.env.DEV) console.error('Failed to record what a note said:', error);
      // With nothing to record there is nothing the owner is missing.
      return recorded.length === 0;
    }
  }

  /**
   * Tell the lake about what was newly checked off, once it is. Several things
   * in one light are its to make one ring of.
   */
  function acknowledge(effects: readonly HabitEffect[], marks: Readonly<Record<string, Mark>>): void {
    for (const effect of effects) {
      if (isWelcome(effect) && !effect.already && marks[effect.id] === 'check') ripple?.start(effect.area, effect.id);
    }
  }

  // ── The owner's own taps ─────────────────────────────────────────────────

  async function assertStands(note: CapturedNote): Promise<void> {
    if ((await standing(note.id)) !== revisionOf(note.text)) throw new NoteChanged();
  }

  /** Put these lines among what the note has recorded, in place of whatever it had for the same days. */
  async function put(note: CapturedNote, effects: readonly HabitEffect[]): Promise<void> {
    await assertStands(note);
    const others = without(factsIn(facts.recordedFrom(note.id)), effects);
    await facts.applyFromNote(identityOf(note), [...others, ...effects.flatMap((effect) => effect.facts)]);
  }

  /** Whether all of this is really on the record. What is no longer a note's to say is left out without a word. */
  function holds(note: CapturedNote, effect: HabitEffect): boolean {
    const held = facts.recordedFrom(note.id);
    return effect.days.every((day) => held.some((one) => one.goalId === effect.goalId && one.day === day));
  }

  async function takeBack(note: CapturedNote, effects: readonly HabitEffect[]): Promise<void> {
    // Gone, and everything recorded from it with it. There is nothing left to take back.
    if ((await standing(note.id)) !== revisionOf(note.text)) return;
    const now = factsIn(facts.recordedFrom(note.id));
    const left = without(now, effects);
    if (left.length !== now.length) await facts.applyFromNote(identityOf(note), left);
  }

  return {
    isOn: async () => {
      try {
        return (await noteReading()) !== null;
      } catch {
        // A device that cannot say what was chosen is not asked to send anything.
        return false;
      }
    },

    read,

    keep: async (note, effect) => {
      const marks = await inTurn(async () => {
        await put(note, [effect]);
        if (!holds(note, effect)) throw new Error('that was not recorded');
        return marksOn([effect]);
      });
      acknowledge([effect], marks);
      return marks[effect.id];
    },

    drop: async (note, effect) => {
      await inTurn(() => takeBack(note, [effect]));
      if (isWelcome(effect) && !effect.already) ripple?.still(effect.area, effect.id);
    },

    overrule: (note, { claims, against }) =>
      inTurn(async () => {
        // The miss first, and usually that is all: the owner's last word on a
        // day decides it, and what was said before stays underneath, to come
        // back if this is undone.
        await put(note, claims);
        // Only what would still have the day checked off, having been said after
        // the note was begun, is taken away. The owner has just said it is wrong.
        const still = new Set(
          standingOn(against).flatMap(({ goalId, day }) => (day.status === 'confirmed' ? [`${goalId} ${day.day}`] : []))
        );
        const taken = against.filter(({ goalId, day }) => still.has(`${goalId} ${day}`));
        for (const { source } of taken) await habits.retract(source.observationId);
        // A tap can be made again. What another note said, or a connected
        // source, cannot be said again on its behalf.
        if (!taken.every(({ source }) => source.source === 'manual')) return null;
        return () =>
          inTurn(async () => {
            for (const { goalId, day } of taken) await habits.check(goalId, day);
            await takeBack(note, claims);
          });
      }),

    carryOut: async (note, proposal, ref) => {
      const { preferences } = await getProfile();
      return carryOut(note, proposal, { ref, zone: preferences.timeZone });
    },

    /*
     * A line deleted, or replaced by its correction, takes what it had recorded
     * with it. Behind anything already being taken in for it, in the same queue,
     * so it is always the last word.
     */
    dispose: onPulseGone((id) => {
      out.get(id)?.abort();
      void inTurn(() => facts.retractNote(id)).catch((error: unknown) => {
        if (import.meta.env.DEV) console.error('Failed to take back what a note had recorded:', error);
      });
    }),
  };
}

let live: LiveNoteReader | null = null;

/** The one reader the app shares, made when it is first asked for and listening from then on. */
export function liveNoteReader(): LiveNoteReader {
  if (live === null) {
    const { facts, habits, ready } = liveHabits();
    // The same ring a tap makes: asked for once a line has been recorded, taken back by that line's undo.
    live = createNoteReader({ facts, habits, ready, ripple: { start: rippleArea, still: stillArea } });
  }
  return live;
}
