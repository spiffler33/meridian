/**
 * What Settings says about speaking to Pulse, and the one thing to decide.
 *
 * The decision is what, if anything, may turn a recording into words: the
 * browser's own recogniser, listening while the owner records, or OpenAI, sent
 * the recording once it is over. Both are off until one is switched on here,
 * only one is on at a time, and the sentence beside each comes from the
 * provider itself, so what is agreed to and what runs are described in one
 * place. The second needs the owner's own key, which is entered here and kept
 * on this device only.
 *
 * It draws its own section, like every other block at the top level of
 * Settings. The way to what is waiting is a plain link to the Pulse page: every
 * view keeps its address, so this needs nothing handed to it.
 */

import { useEffect, useState } from 'react';

import { Section } from '../components/Section';
import { checkKey } from '../lib/openai';
import type { KeyCheck } from '../lib/openai';
import { MAX_KEPT_RECORDINGS, MAX_RECORDING_MS } from './limits';
import { chooseProvider, chosenProvider } from './settings';
import { browserSpeech, none, openaiSpeech } from './transcription';
import type { Availability, TranscriptionProvider } from './transcription';
import { usePending } from './usePending';
import { clearVoiceKey, loadVoiceKey, saveVoiceKey } from './voiceKey';

const MINUTES = MAX_RECORDING_MS / 60_000;

/** What a look at the key found, in this page's register. */
const KEY_CHECK_TEXT: Readonly<Record<KeyCheck, string>> = {
  ok: 'openai accepts this key, and it can use the model that reads recordings. whether the account has credit only a recording can tell.',
  refused: 'openai does not accept this key.',
  'no-model': 'openai accepts this key, but it cannot use the model that reads recordings. check what the key is allowed to do.',
  unconfirmed: 'could not check right now. this says nothing about the key.',
};

export function CaptureSettings() {
  const pending = usePending();
  const waiting = pending.waiting.length;
  /** The provider switched on here. Null until this device has said. */
  const [chosen, setChosen] = useState<TranscriptionProvider | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);

  /** Whether a key is saved on this device. The field below is a draft until it is. */
  const [hasKey, setHasKey] = useState(false);
  const [draft, setDraft] = useState('');
  const [keyVisible, setKeyVisible] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyNote, setKeyNote] = useState<string | null>(null);
  const [keyFailed, setKeyFailed] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([chosenProvider(), browserSpeech.availability(), loadVoiceKey()]).then(
      ([provider, answer, key]) => {
        if (!live) return;
        setChosen(provider);
        setAvailability(answer);
        setHasKey(key.length > 0);
        setDraft(key);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);

  const on = chosen === browserSpeech;
  const sending = chosen === openaiSpeech;

  const choose = async (provider: TranscriptionProvider) => {
    setFailed(false);
    try {
      await chooseProvider(provider);
      setChosen(provider);
    } catch {
      // The box stays where the store says it is.
      setFailed(true);
    }
  };

  const saveKey = async () => {
    const key = draft.trim();
    if (key.length === 0) return;
    setKeyBusy(true);
    setKeyFailed(false);
    setKeyNote(null);
    try {
      await saveVoiceKey(key);
      setHasKey(true);
      setDraft(key);
      setKeyNote('saved on this device. it is never in the journal or the backup.');
    } catch {
      setKeyFailed(true);
    } finally {
      setKeyBusy(false);
    }
  };

  const clearKey = async () => {
    setKeyBusy(true);
    setKeyFailed(false);
    setKeyNote(null);
    try {
      // Off first: switched on with no key is a recording that cannot be sent.
      if (sending) {
        await chooseProvider(none);
        setChosen(none);
      }
      await clearVoiceKey();
      setHasKey(false);
      setDraft('');
      setKeyNote('removed from this device.');
    } catch {
      setKeyFailed(true);
    } finally {
      setKeyBusy(false);
    }
  };

  /** Asks OpenAI about the key. Reading a model's description is not charged for. */
  const check = async () => {
    const key = draft.trim();
    if (key.length === 0) return;
    setKeyBusy(true);
    setKeyFailed(false);
    setKeyNote(null);
    try {
      setKeyNote(KEY_CHECK_TEXT[await checkKey(key)]);
    } finally {
      setKeyBusy(false);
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
          onChange={(event) => void choose(event.target.checked ? browserSpeech : none)}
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

      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={sending}
          // Off can always be chosen. On needs a key to send with.
          disabled={chosen === null || (!hasKey && !sending)}
          onChange={(event) => void choose(event.target.checked ? openaiSpeech : none)}
          className="mt-1 accent-accent"
        />
        <span className="space-y-1">
          <span className="block text-sm text-text">turn my recordings into words with openai, using my own api key</span>
          <span className="block text-xs leading-relaxed text-text-muted">{openaiSpeech.privacy}</span>
          <span className="block text-xs leading-relaxed text-text-muted">
            a recording is sent once, when you stop it, or when you tap “turn into words” on one that is waiting. never by
            itself. what comes back is put in front of you to correct, and nothing is saved until you save it.
          </span>
        </span>
      </label>
      <div className="space-y-2 pl-6">
        <label htmlFor="openai-api-key" className="block text-xs text-text-secondary">
          openai api key
        </label>
        <div className="flex gap-2">
          <input
            id="openai-api-key"
            type={keyVisible ? 'text' : 'password'}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setKeyNote(null);
            }}
            placeholder="sk-..."
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="min-w-0 flex-1 rounded border border-border bg-transparent px-2 py-1.5 text-sm text-text outline-none focus:border-accent"
          />
          {/* Settings holds another key with the same controls, so each of these says whose it is. */}
          <button
            type="button"
            onClick={() => setKeyVisible(!keyVisible)}
            aria-label={`${keyVisible ? 'hide' : 'show'} the openai key`}
            className="rounded border border-border px-2 py-1.5 text-xs text-text-muted hover:text-text"
          >
            {keyVisible ? 'hide' : 'show'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void saveKey()}
            disabled={keyBusy || draft.trim().length === 0}
            aria-label="save key for openai"
            className="rounded border border-border px-3 py-1.5 text-sm text-text-muted transition-colors hover:text-accent disabled:opacity-50"
          >
            save key
          </button>
          <button
            type="button"
            onClick={() => void check()}
            disabled={keyBusy || draft.trim().length === 0}
            aria-label="check key with openai"
            className="rounded border border-border px-3 py-1.5 text-sm text-text-muted transition-colors hover:text-accent disabled:opacity-50"
          >
            check key
          </button>
          {hasKey ? (
            <button
              type="button"
              onClick={() => void clearKey()}
              disabled={keyBusy}
              aria-label="clear the openai key"
              className="rounded border border-border px-3 py-1.5 text-sm text-text-muted transition-colors hover:text-error disabled:opacity-50"
            >
              clear
            </button>
          ) : null}
        </div>
        {keyNote !== null ? (
          <p role="status" className="text-xs leading-relaxed text-text-muted">
            {keyNote}
          </p>
        ) : null}
        {keyFailed ? (
          <p role="alert" className="text-xs text-error">
            not changed. this device could not save it.
          </p>
        ) : null}
        <p className="text-xs leading-relaxed text-text-muted">
          a key comes from{' '}
          <a
            href="https://platform.openai.com/api-keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent hover:underline"
          >
            platform.openai.com
          </a>
          . the api has its own billing: a chatgpt subscription does not by itself pay for it.
        </p>
      </div>
      {failed ? (
        <p role="alert" className="text-xs text-error">
          not changed. this device could not save the choice.
        </p>
      ) : null}

      <p className="text-xs leading-relaxed text-text-muted">
        {/* "Stay on this device" is only true while nothing is switched on that sends one. */}
        {sending
          ? 'recordings are stored on this device, and one leaves it only to be sent to openai for its words, as above. '
          : 'recordings stay on this device. '}
        they are never in the journal, the backup or a cache. up to {MINUTES} minutes each, {MAX_KEPT_RECORDINGS} at a
        time. one goes when its words are saved as a note, or when you discard it, and never by itself.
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
