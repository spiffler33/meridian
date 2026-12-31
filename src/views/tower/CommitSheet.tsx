/**
 * The commitment sheet: when a Tower item is due, how long it takes, and which
 * areas it is for.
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

import { useCallback, useEffect, useRef, useState } from 'react';

import { Sheet } from '../../components/lake/Sheet';
import { clockLabel, instantAtMinute, localDay } from '../../direction';
import type { Area, Preferences } from '../../direction/types';
import { useLayers } from '../../hooks/useLayer';
import { deviceTimeZone } from '../../lib/calendar';
import type { AreaLinkRow } from '../../lib/directionRows';
import { closeLayer } from '../../lib/layers';
import { getTowerItems } from '../../services/data';
import type { AreaLinkPatch } from '../../services/direction';
import { getAreaLink, getProfile, setAreaLink } from '../../services/direction';
import type { TowerItem } from '../../types';
import { isDay, minutesOfTime } from '../direction/days';
import '../direction/direction.css';
import { AreaPills, Editor, Field, Problem } from '../direction/parts';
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
  if (item === undefined || item.status !== 'active') return null;
  return { item, link, preferences: profile.preferences };
}

// ============================================================================
// The form
// ============================================================================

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
  const asked = attempt > 0;

  /** One write, and only of what differs. Closes once it is durable, or says it was refused and stays. */
  const write = async (patch: AreaLinkPatch) => {
    if (saving.current) return;
    if (Object.keys(patch).length > 0) {
      saving.current = true;
      setFailed(false);
      try {
        await setAreaLink(ref, patch);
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
  });

  /** The due time and nothing else: how long it takes is still true without one. */
  const removeDue = () => {
    if (minutesError !== null) setAttempt(attempt + 1);
    else void write({ ...others(), dueAtMs: null });
  };

  const save = () => {
    if (dayError !== null || timeError !== null || minutesError !== null) {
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
      </Editor>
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
