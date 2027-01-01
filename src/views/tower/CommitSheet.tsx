/**
 * The commitment sheet: what the owner said they would do, when it is due, how
 * long it takes, which areas it is for, and whether it is waiting on somebody.
 *
 * This is where "a real commitment the owner recorded" is recorded. The sky can
 * say `Project sign-off · 20 min · Due by 17:00` only because somebody wrote
 * the 17:00 and the 20 down, and nothing else in the app will ever supply
 * either: not the item's words, not its expected-by date, not its effort.
 *
 * The day and the time are local to the owner's own zone, the one their profile
 * keeps, whichever device this happens to be. Everything is optional, only what
 * changed is written, and saving with nothing changed writes nothing.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { Sheet } from '../../components/lake/Sheet';
import { clockLabel, instantAtMinute, localDay } from '../../direction';
import type { Area, Preferences } from '../../direction/types';
import { useLayers } from '../../hooks/useLayer';
import { deviceTimeZone } from '../../lib/calendar';
import type { AreaLinkRow } from '../../lib/directionRows';
import { closeLayer } from '../../lib/layers';
import { scheduleFlush } from '../../lib/sync';
import { deleteTowerItem, getTowerItems, updateTowerItem } from '../../services/data';
import type { TowerItemInput } from '../../services/data';
import type { AreaLinkPatch } from '../../services/direction';
import { getAreaLink, getProfile, setAreaLink } from '../../services/direction';
import type { TowerItem, TowerStatus } from '../../types';
import { isDay, minutesOfTime } from '../direction/days';
import '../direction/direction.css';
import { AreaPills, Editor, Field, Pill, PillGroup, Problem, Remove, Tick } from '../direction/parts';
import { commitLayer, committing, towerRef } from './commitment';

// ============================================================================
// What is recorded now
// ============================================================================

interface Held {
  /** Moves with every reading, so a sheet opened again starts from what is recorded then. */
  key: number;
  item: TowerItem;
  link: AreaLinkRow | null;
  preferences: Preferences;
}

/** The item and what hangs on it, or null when it is no longer something to act on. */
async function readHeld(itemId: string): Promise<Omit<Held, 'key'> | null> {
  const [items, link, profile] = await Promise.all([getTowerItems(), getAreaLink(towerRef(itemId)), getProfile()]);
  const item = items.find(entry => entry.id === itemId);
  if (item === undefined || item.status === 'done') return null;
  return { item, link, preferences: profile.preferences };
}

// ============================================================================
// The form
// ============================================================================

/** Where it stands. Done is not one of them: that is the circle's to say. */
const STATUSES: { status: TowerStatus; label: string }[] = [
  { status: 'active', label: 'To do' },
  { status: 'waiting', label: 'Waiting' },
  { status: 'someday', label: 'Someday' },
];

function sameAreas(a: readonly Area[], b: readonly Area[]): boolean {
  return a.length === b.length && a.every(area => b.includes(area));
}

function CommitForm({ held, onClose }: { held: Held; onClose: () => void }) {
  const { item, link, preferences } = held;
  const { timeZone } = preferences;
  const ref = towerRef(item.id);

  const dueMs = link === null || link.dueAt === null ? null : Date.parse(link.dueAt);
  const wasDay = dueMs === null ? '' : localDay(dueMs, timeZone);
  const wasTime = dueMs === null ? '' : clockLabel(dueMs, timeZone);
  const wasMinutes = link === null || link.estimateMin === null ? '' : String(link.estimateMin);
  const wasAreas = link?.areas ?? [];

  const [day, setDay] = useState(wasDay);
  const [time, setTime] = useState(wasTime);
  const [minutes, setMinutes] = useState(wasMinutes);
  const [areas, setAreas] = useState<Area[]>(wasAreas);
  const [text, setText] = useState(item.text);
  const [status, setStatus] = useState(item.status);
  const [waitingOn, setWaitingOn] = useState(item.waitingOn ?? '');
  const [pinned, setPinned] = useState(link?.pinned ?? false);
  const group = useId();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);

  const clock = time === '' ? null : minutesOfTime(time);
  const amount = minutes.trim() === '' ? null : Number(minutes);
  // A day on its own is not a due time, and the app will not make one up.
  const timeError = day !== '' && clock === null ? 'Choose a time as well, or clear the day.' : null;
  const dayError = day !== '' && !isDay(day) ? 'Choose a day, or leave it empty for today.' : null;
  const minutesError =
    amount !== null && !(Number.isInteger(amount) && amount > 0) ? 'A whole number of minutes, above zero.' : null;
  const textError = text.trim() === '' ? 'Write a few words first.' : null;
  const asked = attempt > 0;

  /** What differs on the item itself. */
  const itself = (): Partial<TowerItemInput> => ({
    ...(text.trim() === item.text ? {} : { text: text.trim() }),
    ...(status === item.status ? {} : { status }),
    ...(status === 'waiting' && waitingOn.trim() !== (item.waitingOn ?? '') ? { waitingOn: waitingOn.trim() } : {}),
  });

  /**
   * Only what differs, on the item and on what hangs on it. They are two
   * records, and so two writes; each is asked for only while it still differs,
   * so trying again after the second was refused does not repeat the first.
   * Closes once it is durable, or says it was refused and stays.
   */
  const write = async (patch: AreaLinkPatch) => {
    if (saving.current) return;
    const own = itself();
    if (Object.keys(patch).length > 0 || Object.keys(own).length > 0) {
      saving.current = true;
      setFailed(false);
      try {
        if (Object.keys(own).length > 0) await updateTowerItem(item.id, own);
        if (Object.keys(patch).length > 0) await setAreaLink(ref, patch);
        scheduleFlush();
      } catch {
        saving.current = false;
        setFailed(true);
        return;
      }
    }
    onClose();
  };

  /** What was changed besides the due time. It is kept whichever button ends the form. */
  const others = (): AreaLinkPatch => ({
    ...(sameAreas(areas, wasAreas) ? {} : { areas }),
    ...(minutes.trim() === wasMinutes ? {} : { estimateMin: amount }),
    ...(pinned === (link?.pinned ?? false) ? {} : { pinned }),
  });

  const [unremoved, setUnremoved] = useState(false);
  const remove = () => {
    if (saving.current) return;
    saving.current = true;
    deleteTowerItem(item.id).then(
      () => {
        scheduleFlush();
        onClose();
      },
      () => {
        saving.current = false;
        setUnremoved(true);
      }
    );
  };

  /** The due time and nothing else: how long it takes is still true without one. */
  const removeDue = () => {
    if (minutesError !== null || textError !== null) setAttempt(attempt + 1);
    else void write({ ...others(), dueAtMs: null });
  };

  const save = () => {
    if (textError !== null || dayError !== null || timeError !== null || minutesError !== null) {
      setAttempt(attempt + 1);
      return;
    }
    const patch = others();
    // Compared as they read on the form, not as instants: a due time recorded
    // to the second by something else is not changed by being looked at.
    if (day !== wasDay || time !== wasTime) {
      const on = day === '' ? localDay(Date.now(), timeZone) : day;
      patch.dueAtMs = clock === null ? null : instantAtMinute(on, clock, timeZone);
    }
    void write(patch);
  };

  return (
    <div className="lkd-kit">
      <Editor label="Commitment" failed={failed} attempt={attempt} onSave={save} onCancel={onClose}>
        <div>
          <div className="lkd-pair">
            <Field label="Due" error={asked ? dayError : null}>
              {wiring => (
                <input
                  {...wiring}
                  type="date"
                  className="lk-field"
                  value={day}
                  onChange={event => setDay(event.target.value)}
                />
              )}
            </Field>
            <Field label="At" error={asked ? timeError : null}>
              {wiring => (
                <input
                  {...wiring}
                  type="time"
                  className="lk-field"
                  value={time}
                  onChange={event => {
                    setTime(event.target.value);
                    // A due time has been started: it is today's until another day is chosen.
                    if (event.target.value !== '' && day === '') setDay(localDay(Date.now(), timeZone));
                  }}
                />
              )}
            </Field>
          </div>
          <p className="lk-small lkd-under">
            {day === '' && time === '' ? 'Empty means no due time.' : null}
            {timeZone === deviceTimeZone() ? null : ` These are ${timeZone} times.`}
          </p>
          {dueMs === null ? null : (
            <button type="button" className="lk-link lkd-add" onClick={removeDue}>
              Remove the due time
            </button>
          )}
        </div>

        <Field label="Takes, in minutes" error={asked ? minutesError : null}>
          {wiring => (
            <input
              {...wiring}
              type="text"
              inputMode="numeric"
              className="lk-field lkd-short"
              value={minutes}
              onChange={event => setMinutes(event.target.value)}
            />
          )}
        </Field>

        <AreaPills legend="Areas" labels={preferences.labels} value={areas} onChange={setAreas} />

        <PillGroup legend="It is">
          {STATUSES.map(({ status: one, label }) => (
            <Pill key={one} type="radio" name={`${group}-status`} checked={status === one} onChange={() => setStatus(one)}>
              {label}
            </Pill>
          ))}
        </PillGroup>
        {status === 'waiting' ? (
          <Field label="Waiting on">
            {wiring => (
              <input
                {...wiring}
                type="text"
                className="lk-field"
                autoComplete="off"
                value={waitingOn}
                onChange={event => setWaitingOn(event.target.value)}
              />
            )}
          </Field>
        ) : null}
        {item.isEvent ? null : (
          <Tick checked={pinned} onChange={setPinned} hint="Until it is done, it comes before anything else that is due.">
            Put it first
          </Tick>
        )}

        <Field label="What it is" error={asked ? textError : null}>
          {wiring => (
            <textarea
              {...wiring}
              className="lk-field"
              rows={2}
              value={text}
              onChange={event => setText(event.target.value)}
            />
          )}
        </Field>
      </Editor>
      <div className="lkd-actions">
        <Remove what={item.text} onRemove={remove} />
      </div>
      {unremoved ? <Problem>It was not removed. Nothing has changed; try again.</Problem> : null}
    </div>
  );
}

// ============================================================================
// The sheet
// ============================================================================

export function CommitSheet() {
  const itemId = committing(useLayers());
  const [held, setHeld] = useState<Held | null>(null);
  const [unread, setUnread] = useState(false);
  const readings = useRef(0);

  // A sheet opened again reads again. Handled while rendering so that what was
  // held for the last one is never shown under this one, and is still there
  // for it to leave with.
  const [openFor, setOpenFor] = useState(itemId);
  if (itemId !== openFor) {
    setOpenFor(itemId);
    if (itemId !== null) {
      setHeld(null);
      setUnread(false);
    }
  }

  useEffect(() => {
    if (itemId === null) return;
    let live = true;
    readHeld(itemId).then(
      next => {
        if (!live) return;
        // Done, put away or deleted since: there is nothing here to date.
        if (next === null) closeLayer(commitLayer(itemId));
        else {
          readings.current += 1;
          setHeld({ ...next, key: readings.current });
        }
      },
      () => {
        if (live) setUnread(true);
      }
    );
    return () => {
      live = false;
    };
  }, [itemId]);

  const close = useCallback(() => {
    if (itemId !== null) closeLayer(commitLayer(itemId));
  }, [itemId]);

  return (
    <Sheet
      open={itemId !== null && (held !== null || unread)}
      onClose={close}
      label="Commitment"
      kicker="Commitment"
      title={held?.item.text}
    >
      {held ? <CommitForm key={held.key} held={held} onClose={close} /> : null}
      {unread ? <Problem>This could not be read just now. Nothing has changed; close it and try again.</Problem> : null}
    </Sheet>
  );
}
