/**
 * What Settings says about having a saved note read for what it says, and the
 * one thing to decide: who, if anyone, reads it.
 *
 * Nothing is the default and always a choice. Switching on anything else looks
 * first, without a note and without a charge, and stays as it was unless the
 * answer was yes. So a service nobody has set up yet cannot be switched on by
 * accident and then fail on every note. Who each one sends to and who it is
 * charged by are its own words, so what is agreed to and what runs are described
 * in one place.
 *
 * It draws its own section, like `CaptureSettings`, and needs nothing handed to
 * it. A key is saved on this device and only its last characters are ever shown.
 */

import { useCallback, useEffect, useId, useState } from 'react';

import { Section } from '../components/Section';
import type { Availability, Checked, Interpreter } from '../interpret/provider';
import {
  chooseInterpreter,
  chosenInterpreter,
  clearRelay,
  INTERPRETERS,
  loadRelay,
  none,
  relay,
  saveRelay,
  usableAddress,
} from '../services/interpretationProviders';

const CHECKED_TEXT: Readonly<Record<Checked, string>> = {
  ok: 'it is there and accepts the key. no note was sent, and nothing was charged. whether the account behind it has credit only a note can tell.',
  refused: 'it does not accept the key.',
  closed: 'the service is there and is not switched on yet.',
  absent: 'nothing that reads notes answered there.',
  unconfirmed: 'could not check right now. this says nothing about the key.',
};

const SHOWN_OF_KEY = 4;
/** Shorter than this, the last characters would be too much of it to show. */
const LONG_ENOUGH = 16;

const button =
  'rounded border border-border px-3 py-1.5 text-sm text-text-muted transition-colors hover:text-accent disabled:opacity-50';
const small = 'text-xs leading-relaxed text-text-muted';

const nameOf = (one: Interpreter) => (one.id === none.id ? 'nothing. i choose by hand' : one.label.toLowerCase());

export function InterpretationSettings() {
  const group = useId();
  /** What is switched on. Null until this device has said. */
  const [chosen, setChosen] = useState<Interpreter | null>(null);
  const [standing, setStanding] = useState<Readonly<Record<string, Availability>>>({});
  const [busy, setBusy] = useState(false);
  /** The last thing said about one of them. */
  const [told, setTold] = useState<{ about: string; words: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const look = useCallback(async () => {
    const found = await Promise.all(INTERPRETERS.map(async (one) => [one.id, await one.availability()] as const));
    setStanding(Object.fromEntries(found));
  }, []);

  useEffect(() => {
    chosenInterpreter().then(setChosen, () => undefined);
    const again = () => void look();
    again();
    // A key can have been saved further up this page, or in another tab.
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [look]);

  /** One thing at a time, and a device that will not store it says so. */
  const attempt = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setTold(null);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      await look();
    }
  };

  const choose = (one: Interpreter) =>
    attempt(async () => {
      if (one.id !== none.id) {
        const now = await one.availability();
        if (!now.available) return setTold({ about: one.id, words: `not switched on. ${now.why}` });
        const found = (await one.check?.()) ?? 'ok';
        if (found !== 'ok') return setTold({ about: one.id, words: `not switched on. ${CHECKED_TEXT[found]}` });
      }
      await chooseInterpreter(one);
      setChosen(one);
    });

  const check = (one: Interpreter) =>
    attempt(async () => setTold({ about: one.id, words: CHECKED_TEXT[(await one.check?.()) ?? 'unconfirmed'] }));

  return (
    <Section label="what a note says">
      <p className={small}>
        a saved note can be read for what it says about your goals: what you did, what you did not, and when. what is clear is
        checked off where you let notes do that, with a way to undo it. anything else is put to you. nothing reads your notes
        until you choose something here, and only one thing does at a time.
      </p>

      <fieldset className="space-y-4" aria-busy={busy}>
        <legend className="mb-3 text-xs text-text-secondary">read by</legend>
        {INTERPRETERS.map((one) => {
          const now = standing[one.id];
          return (
            <div key={one.id} className="space-y-2">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="radio"
                  name={group}
                  checked={chosen?.id === one.id}
                  disabled={chosen === null || busy}
                  onChange={() => void choose(one)}
                  className="mt-1 accent-accent"
                />
                <span className="space-y-1">
                  <span className="block text-sm text-text">{nameOf(one)}</span>
                  <span className={`block ${small}`}>{one.privacy}</span>
                  {one.id === none.id ? null : <span className={`block ${small}`}>{one.cost}</span>}
                </span>
              </label>
              {one.id === none.id ? null : (
                <div className="space-y-2 pl-6">
                  {now !== undefined && !now.available ? (
                    <p className={small}>{chosen?.id === one.id ? `chosen, and it cannot read anything now: ${now.why}` : now.why}</p>
                  ) : null}
                  {one.id === relay.id ? <Service busy={busy} attempt={attempt} isOn={chosen?.id === relay.id} onOff={() => setChosen(none)} /> : null}
                  {one.check !== undefined && now?.available ? (
                    <button type="button" className={button} disabled={busy} onClick={() => void check(one)} aria-label={`check ${nameOf(one)}`}>
                      check
                    </button>
                  ) : null}
                  {told?.about === one.id ? (
                    <p role="status" className={small}>
                      {told.words}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      {failed ? (
        <p role="alert" className="text-xs text-error">
          not changed. this device could not save it.
        </p>
      ) : null}

      <div className="space-y-2">
        <p className={small}>
          <span className="text-text-secondary">what is sent, </span>once, when you save a note, correct one, tap “try again”, or
          tap “read it” on a line in pulse history: its words, the day and time you began it and your time zone, and for each goal you let notes speak to, its name, other
          names you gave it, its area, whether it is something to do or to stay under, and its unit. also the names of the parts of
          your work morning.
        </p>
        <p className={small}>
          <span className="text-text-secondary">what never is: </span>the titles of your open commitments, your targets and how they
          are going, what matters more to you, your calendar, your other notes, and any goal you keep notes out of.
        </p>
        <p className={small}>
          <span className="text-text-secondary">never by itself: </span>not when the app opens or syncs, not for a note from before or
          from another device unless you tap it, and not a second time when it fails.
        </p>
        <p className={small}>
          this is a different job from the coding a note gets when a claude key is saved here, which labels it for your day. with both on, a
          note you save is sent once to each, and each is charged for.
        </p>
      </div>
    </Section>
  );
}

/** The address of the owner's own service, and the key it knows this app by. */
function Service({ busy, attempt, isOn, onOff }: {
  busy: boolean;
  attempt: (work: () => Promise<void>) => Promise<void>;
  isOn: boolean;
  onOff: () => void;
}) {
  const id = useId();
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  /** The end of the key that is saved, '' for one too short to show any of, or null when there is none. */
  const [saved, setSaved] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const show = useCallback((found: { address: string; key: string }) => {
    setAddress(found.address.length > 0 ? found.address : location.origin);
    setSaved(found.key.length === 0 ? null : found.key.length < LONG_ENOUGH ? '' : found.key.slice(-SHOWN_OF_KEY));
  }, []);
  useEffect(() => {
    loadRelay().then(show, () => undefined);
  }, [show]);

  const save = () =>
    attempt(async () => {
      setNote(null);
      const where = address.trim();
      if (usableAddress(where) === null) {
        setNote('not saved. this build may only send a note to an address it was made for, and the one that always is, is this app’s own.');
        return;
      }
      const given = key.trim();
      await saveRelay({ address: where, key: given.length > 0 ? given : (await loadRelay()).key });
      setKey('');
      show(await loadRelay());
      setNote('saved on this device. it is never in the journal or the backup.');
    });

  const clear = () =>
    attempt(async () => {
      setNote(null);
      // Off first: switched on with no key is a note that cannot be sent.
      if (isOn) {
        await chooseInterpreter(none);
        onOff();
      }
      await clearRelay();
      show(await loadRelay());
      setNote('removed from this device.');
    });

  const field = 'w-full rounded border border-border bg-transparent px-2 py-1.5 text-sm text-text outline-none focus:border-accent';
  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-address`} className="block text-xs text-text-secondary">
        address of your service
      </label>
      <input id={`${id}-address`} type="url" value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} className={field} />
      <label htmlFor={`${id}-key`} className="block text-xs text-text-secondary">
        key for your service
      </label>
      <input
        id={`${id}-key`}
        type="password"
        value={key}
        onChange={(event) => setKey(event.target.value)}
        placeholder={saved === null ? '' : saved === '' ? 'one is saved' : `one is saved, ending in ${saved}`}
        autoComplete="off"
        className={field}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || (key.trim().length === 0 && saved === null)} onClick={() => void save()} aria-label="save your service">
          save
        </button>
        {saved === null ? null : (
          <button type="button" className={button} disabled={busy} onClick={() => void clear()} aria-label="clear your service">
            clear
          </button>
        )}
      </div>
      {note === null ? null : (
        <p role="status" className={small}>
          {note}
        </p>
      )}
      <p className={small}>no such service comes with this app. how to set one up is in its documents, under interpretation.</p>
    </div>
  );
}
