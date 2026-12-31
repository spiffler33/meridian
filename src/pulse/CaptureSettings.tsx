/**
 * What Settings says about speaking to Pulse, and the one thing to decide.
 *
 * The decision is whether the browser's own recogniser may listen while the
 * owner records. It is off until it is switched on here, and the sentence
 * beside it comes from the provider itself, so what is agreed to and what runs
 * are described in one place.
 *
 * It draws its own section, like every other block at the top level of
 * Settings. The way to what is waiting is a plain link to the Pulse page: every
 * view keeps its address, so this needs nothing handed to it.
 */

import { useEffect, useState } from 'react';

import { Section } from '../components/Section';
import { MAX_KEPT_RECORDINGS, MAX_RECORDING_MS } from './limits';
import { chooseProvider, chosenProvider } from './settings';
import { browserSpeech, none } from './transcription';
import type { Availability } from './transcription';
import { usePending } from './usePending';

const MINUTES = MAX_RECORDING_MS / 60_000;

export function CaptureSettings() {
  const pending = usePending();
  const waiting = pending.waiting.length;
  const [on, setOn] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([chosenProvider(), browserSpeech.availability()]).then(
      ([provider, answer]) => {
        if (!live) return;
        setOn(provider === browserSpeech);
        setAvailability(answer);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);

  const choose = async (next: boolean) => {
    setFailed(false);
    try {
      await chooseProvider(next ? browserSpeech : none);
      setOn(next);
    } catch {
      // The box stays where the store says it is.
      setFailed(true);
    }
  };

  const missing = availability !== null && !availability.available;

  return (
    <Section label="voice">
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={on}
          // Off can always be chosen, even where on would do nothing.
          disabled={availability === null || (missing && !on)}
          onChange={(event) => void choose(event.target.checked)}
          className="mt-1 accent-accent"
        />
        <span className="space-y-1">
          <span className="block text-sm text-text">turn what i say into words with this browser’s recogniser</span>
          <span className="block text-xs leading-relaxed text-text-muted">{browserSpeech.privacy}</span>
          <span className="block text-xs leading-relaxed text-text-muted">
            what it hears is put in front of you to correct. nothing is saved until you save it.
          </span>
        </span>
      </label>
      {missing ? <p className="text-xs text-text-muted">{availability.why}</p> : null}
      {failed ? (
        <p role="alert" className="text-xs text-error">
          not changed. this device could not save the choice.
        </p>
      ) : null}

      <p className="text-xs leading-relaxed text-text-muted">
        recordings stay on this device. they are never in the journal, the backup or a cache. up to {MINUTES} minutes
        each, {MAX_KEPT_RECORDINGS} at a time. one goes when its words are saved as a note, or when you discard it,
        and never by itself.
      </p>
      <p className="text-xs text-text-muted">
        {pending.unread ? (
          'what is waiting on this device cannot be read right now.'
        ) : waiting === 0 ? (
          'nothing is waiting to be typed out.'
        ) : (
          <>
            {waiting} waiting to be finished.{' '}
            <a href="#view=pulse" className="text-accent hover:underline">
              open them in pulse
            </a>
          </>
        )}
      </p>
    </Section>
  );
}
