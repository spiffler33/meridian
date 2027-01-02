/**
 * Pulse history — the day's notes, and a box to add to them.
 *
 * Pulse in the navigation is the capture sheet, over whatever page it is opened
 * from. This is the page behind it: a link in that sheet, and an address.
 *
 * The shape is a conversation: the day reads downward, oldest at the top, the
 * box docked at the foot of the screen, and the newest line landing directly
 * above it. Arriving puts the cursor in the box, so there is nothing to tap
 * before typing. Escape gives the keyboard back to the rest of the app, which is
 * otherwise unreachable while a field has focus.
 *
 * It opens on today and steps back a day at a time. The box and the day's eating
 * belong to today: a line said now is about now, and a day that is over is only
 * read and put right. Any line can be corrected or deleted on any day. Where the
 * owner has something switched on that reads notes, one saved here, typed or
 * corrected, is read once, and what it said is shown under it. Any other line is
 * read only for their own tap on that line.
 *
 * What was recorded or half-typed and never saved is the exception: it is shown
 * whatever day it is from, between the stream and the box, because it is not
 * part of a day until it is a note (`KeptRecordings`).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Chip } from '../components/Chip';
import { Dock } from '../components/Dock';
import { Icon } from '../components/lake/icons';
import { deviceTimeZone, timeLabel } from '../lib/calendar';
import { useApp } from '../store/AppContext';
import { usePulses } from '../hooks/usePulses';
import type { Pulses } from '../hooks/usePulses';
import { dayNutrition, kcalLabel } from '../lib/ledger';
import type { DayNutrition } from '../lib/ledger';
import { effectChipLabel, effectKey, vocabChipLabel } from '../lib/pulse';
import type { NoteReader } from '../pulse/contract';
import { useIsHistoryPage } from '../pulse/historyPage';
import { KeptRecordings } from '../pulse/KeptRecordings';
import { LineEditor } from '../pulse/LineEditor';
import { Receipt } from '../pulse/Receipt';
import { usePending } from '../pulse/usePending';
import { useReadings } from '../pulse/useReadings';
import type { Readings } from '../pulse/useReadings';
import { addDays, getToday, parseDate } from '../utils/dates';
import type { PulseRow } from '../lib/entities';

export interface PulseViewProps {
  /** Opens the capture sheet, from the owner's tap. Without it there is no microphone here to tap. */
  onCapture?: () => void;
  /** The day to show. Today when left out, and for a day that has not come. */
  selectedDate?: string;
  onDateSelect?: (day: string) => void;
  /** Reads a note saved here, when the owner has switched that on. */
  reader?: NoteReader;
}

export function PulseView({ onCapture, selectedDate, onDateSelect, reader }: PulseViewProps) {
  const today = getToday();
  const day = selectedDate !== undefined && selectedDate < today ? selectedDate : today;
  const isToday = day === today;
  const timeZone = deviceTimeZone();
  const readings = useReadings(reader);
  const pulses = usePulses(day, timeZone, readings.read);
  const { waiting, unread } = usePending();
  const { profile } = useApp();
  useIsHistoryPage();

  // Pinned to the bottom: arriving shows the newest, and a captured line
  // scrolls itself into view rather than landing under the fold. Before paint,
  // so the jump is never seen. What is waiting sits below the stream, so it
  // arriving moves the foot of the page as well.
  //
  // Correcting an older line is the one change that is not an arrival. The
  // owner is up there reading it, so the page stays where they are until
  // something new is said. Nor does a day that is over have a foot to stand at.
  const newest = pulses.today.at(-1)?.id;
  const heldWhile = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!isToday) return;
    if (heldWhile.current !== undefined && heldWhile.current === newest) return;
    heldWhile.current = undefined;
    window.scrollTo(0, document.body.scrollHeight);
  }, [pulses.today, waiting, newest, isToday]);

  const actions: Pulses = {
    ...pulses,
    correct: (id, text) => {
      if (id !== newest) heldWhile.current = newest;
      return pulses.correct(id, text);
    },
  };

  return (
    <>
      {onDateSelect === undefined ? null : (
        <DayBar day={day} today={today} onSelect={onDateSelect} />
      )}
      <PulseStream key={day} pulses={pulses.today} timeZone={timeZone} actions={actions} readings={readings} />
      {pulses.today.length > 0 ? null : (
        // What this device has, which is all that can be said of it: another's may still be on their way.
        <p role="status" className="lk-sans text-sm text-text-muted">
          {pulses.known ? 'No notes on this device for this day.' : 'Looking for this day’s notes.'}
        </p>
      )}
      <KeptRecordings waiting={waiting} unread={unread} timeZone={timeZone} onSaved={readings.read} />
      {isToday ? (
        <Dock>
          <NutritionLine
            total={dayNutrition(pulses.today, today, timeZone)}
            target={profile?.kcal_target ?? null}
          />
          <PulseCapture onCapture={pulses.capture} onSpeak={onCapture} />
        </Dock>
      ) : null}
    </>
  );
}

/** `Tuesday 12 January`, and the year only when it is another one. */
function dayTitle(day: string, today: string): string {
  return parseDate(day).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' as const }),
  });
}

/** Which day this is, and the ways to another. There is none after today: nothing has been said tomorrow. */
function DayBar({ day, today, onSelect }: { day: string; today: string; onSelect: (day: string) => void }) {
  return (
    <div className="lk pc-day">
      <h2 className="lk-title">{day === today ? 'Today' : dayTitle(day, today)}</h2>
      <div className="pc-day-steps">
        <button type="button" className="pc-day-step" aria-label="previous day" onClick={() => onSelect(addDays(day, -1))}>
          <Icon name="chevron-left" size={22} />
        </button>
        <span className="pc-day-step">
          <Icon name="calendar-days" size={20} />
          <input
            type="date"
            aria-label="select date"
            value={day}
            max={today}
            onClick={(event) => {
              // A laptop opens its picker only from the small mark inside the field, which is not seen here.
              try {
                event.currentTarget.showPicker();
              } catch {
                // Where it cannot be asked for, the tap itself does it.
              }
            }}
            onChange={(event) => {
              const picked = event.target.value;
              if (picked.length > 0) onSelect(picked > today ? today : picked);
            }}
          />
        </span>
        <button type="button" className="pc-day-step" aria-label="next day" disabled={day === today} onClick={() => onSelect(addDays(day, 1))}>
          <Icon name="chevron-right" size={22} />
        </button>
      </div>
    </div>
  );
}

/**
 * The day's stream.
 *
 * A ledger, not a feed: mono clock, the line as it was said, and nothing else
 * on it. An empty day is one line above this, said only once the store has
 * answered.
 *
 * Nothing here edits a line. Behind a kebab are the two ways to be rid of a
 * wrong one: `delete`, and `correct`, which puts new words in its place at the
 * moment it was about and leaves what was first said in the journal. Two taps
 * either way, which is what keeps a pocket from erasing a line, and which works
 * with a finger — a hover-only control is invisible on the device this app
 * mostly runs on.
 */
function PulseStream({
  pulses,
  timeZone,
  actions,
  readings,
}: {
  pulses: readonly PulseRow[];
  timeZone: string;
  actions: Pulses;
  readings: Readings;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);

  if (pulses.length === 0) return null;

  return (
    <ul className="space-y-2">
      {pulses.map((pulse) => (
        // A grid rather than a row: the chips sit in the text's own column,
        // under the line they belong to, without anything having to know how
        // wide a timestamp is.
        <li key={pulse.id} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3 gap-y-2">
          <span className="flex items-center gap-1.5">
            {/*
              Hollow = uncoded, filled = coded. No spinner, no color beyond
              this: the coder runs invisibly, and uncoded is a calm, valid
              state rather than a loading one.
            */}
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full border border-text-muted ${
                pulse.signal === undefined ? 'bg-transparent' : 'bg-text-muted'
              }`}
            />
            <time className="font-mono text-xs tabular-nums text-text-muted">
              {timeLabel(pulse.at, timeZone)}
            </time>
          </span>
          {correctingId === pulse.id ? (
            <LineEditor
              label={`correct the pulse at ${timeLabel(pulse.at, timeZone)}`}
              initial={pulse.text}
              onSave={async (text) => {
                const saved = await actions.correct(pulse.id, text);
                if (saved) setCorrectingId(null);
                return saved;
              }}
              onLeave={() => setCorrectingId(null)}
            />
          ) : (
            <span className="lk-sans text-base text-text">
              {pulse.text}
            </span>
          )}
          <span className="flex items-baseline gap-3">
            {openId === pulse.id && (
              <>
                {readings.on && readings.of(pulse.id) === null ? (
                  <button
                    onClick={() => {
                      setOpenId(null);
                      readings.read({ id: pulse.id, at: pulse.at, text: pulse.text });
                    }}
                    className="text-xs text-accent hover:underline"
                  >
                    read it
                  </button>
                ) : null}
                <button
                  onClick={() => {
                    setOpenId(null);
                    setCorrectingId(pulse.id);
                  }}
                  className="text-xs text-text-muted transition-colors hover:text-text"
                >
                  correct
                </button>
                <button
                  onClick={() => {
                    setOpenId(null);
                    actions.remove(pulse.id);
                  }}
                  className="text-xs text-error hover:underline"
                >
                  delete
                </button>
              </>
            )}
            <button
              onClick={() => setOpenId(openId === pulse.id ? null : pulse.id)}
              aria-label={`actions for the pulse at ${timeLabel(pulse.at, timeZone)}`}
              aria-expanded={openId === pulse.id}
              className="font-mono text-xs text-text-muted transition-colors hover:text-text"
            >
              ···
            </button>
          </span>
          <PulseChips pulse={pulse} actions={actions} />
          <PulseReading of={readings.of(pulse.id)} />
        </li>
      ))}
    </ul>
  );
}

/** What the line above was understood to say, for one just saved here. The sheet's own receipt, on the page's paper. */
function PulseReading({ of }: { of: ReturnType<Readings['of']> }) {
  if (of === null) return null;
  return (
    <div className="lk pc-on-page col-start-2 col-span-2">
      <Receipt reading={of.reading} acts={of.acts} />
    </div>
  );
}

/**
 * The proposals under one line.
 *
 * Nothing renders when a pulse has none, which is most of them — a coding
 * usually classifies and proposes nothing at all, and an empty row under every
 * line would turn the stream into a form. Effects first, in the order the
 * coder gave them, then the vocabulary proposal, which is the only one that
 * changes what the coder reads next.
 */
function PulseChips({ pulse, actions }: { pulse: PulseRow; actions: Pulses }) {
  const effects = pulse.effects ?? [];
  const proposal = pulse.vocabProposal ?? null;
  if (effects.length === 0 && proposal === null) return null;

  return (
    <div className="col-start-2 col-span-2 flex flex-wrap items-center gap-2">
      {effects.map((effect) => (
        <Chip
          // The effect itself, never its position — as the React key, and as
          // what the tap carries. An apply removes one and shifts the rest
          // down: React would reuse the node of the chip that was there,
          // swapping the label under a finger already on its way to the
          // button, and a position would name whatever moved into it.
          key={effectKey(effect)}
          label={effectChipLabel(effect)}
          onApply={() => actions.applyEffect(pulse.id, effect)}
          onDismiss={() => actions.dismissEffect(pulse.id, effect)}
        />
      ))}
      {proposal !== null && (
        <Chip
          label={vocabChipLabel(proposal)}
          onApply={() => actions.applyVocab(pulse.id)}
          onDismiss={() => actions.dismissVocab(pulse.id)}
        />
      )}
    </div>
  );
}

/**
 * The day's eating, on one line above the box.
 *
 * An instrument, not a message. It says nothing about the number — no colour
 * that changes with the total, no word for over or under, no encouragement
 * (fence 6). The target, when the owner has set one, is printed in the same
 * face and weight: a number beside a number.
 *
 * **One number, and the owner's own words for it.** This line used to print
 * as many as five — total, target, estimated share, uncounted tally, protein —
 * and the owner's verdict on living with it was that it is unreadable at a
 * glance (2026-08-29). Estimated share and protein are gone from here: how
 * much of a total rests on a guess is a question asked while reviewing a week,
 * and Energy's bars already answer it in the one place it is asked. This line
 * is read thirty times a day, in passing, and it has one job.
 *
 * The uncounted tally survives as a `+`, because dropping it outright would
 * make the line lie: a day with an unsizeable meal in it is not the day the
 * bare number describes. `980+ kcal` is that fact in one character — at least
 * this much — with no second figure and no word to decode.
 *
 * Nothing renders on a day with no food logged. An empty instrument above the
 * box every morning would turn the capture page into a form with a blank
 * field at the top of it, and a zero is not a fact here — it is the absence
 * of one.
 */
function NutritionLine({ total, target }: { total: DayNutrition; target: number | null }) {
  if (total.kcal <= 0 && total.uncounted === 0) return null;

  // "At least", and never "about": the counted calories are all there, and
  // what the `+` stands for is the food that has no number rather than any
  // doubt about this one.
  const parts = [`${kcalLabel(total.kcal)}${total.uncounted > 0 ? '+' : ''} kcal`];
  // Provisional by the plan's own words — the shape of this is Gate 5's to
  // settle, and it is one array entry to move or delete.
  if (target !== null) parts.push(`of ${kcalLabel(target)}`);

  return <p className="pt-3 font-mono text-xs tabular-nums text-text-muted">{parts.join(' · ')}</p>;
}

/**
 * The capture box, at the foot of the page.
 *
 * One field and nothing else — no pickers, no button, no confirmation. Enter
 * saves and the field clears; an empty Enter does nothing. The text goes back
 * into the field if the write failed, because the alternative is a sentence
 * the owner said and the app quietly lost.
 *
 * `focus:outline-none` on the input is paid for by the rule above it, which
 * takes the accent while the box has focus: the affordance moves, it does not
 * disappear.
 *
 * The microphone beside it opens the capture sheet, where the page was given a
 * way to. It is the same note either way.
 */
function PulseCapture({
  onCapture,
  onSpeak,
}: {
  onCapture: (text: string) => Promise<boolean>;
  onSpeak?: () => void;
}) {
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    box.current?.focus();
  }, []);

  const submit = useCallback(async () => {
    const text = draft;
    if (text.trim().length === 0) return;
    // Cleared first: the box is empty the instant the owner hits Enter, and
    // the next thought can start being typed into it while this one is
    // reaching IndexedDB.
    setDraft('');
    const saved = await onCapture(text);
    if (!saved) setDraft((previous) => (previous.length === 0 ? text : previous));
  }, [draft, onCapture]);

  return (
    <div className="flex items-center border-t border-border py-3 transition-colors focus-within:border-accent">
      <input
        ref={box}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
          // The view keys are dead while a field has focus, which is the whole
          // app while this page is open. Escape is the way back out.
          if (e.key === 'Escape') box.current?.blur();
        }}
        placeholder="what's happening…"
        aria-label="capture a pulse"
        className="lk-sans w-full bg-transparent text-base text-text placeholder:text-text-muted focus:outline-none"
      />
      {onSpeak !== undefined && (
        // Its reach is a finger's, and the row keeps the height it has without it.
        <button
          type="button"
          onClick={onSpeak}
          aria-label="record a pulse"
          className="-my-2.5 flex h-11 w-11 flex-none items-center justify-center text-accent transition-colors hover:text-text"
        >
          <Icon name="mic" size={20} />
        </button>
      )}
    </div>
  );
}
