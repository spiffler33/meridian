/** A single choice for note reading and voice. Retain previously configured relay users. */
import { openai } from './interpretationOpenAI';
import { interpreter as claude } from './interpretationClaude';
import { pulseSetup } from '../pulse/provider';
import { deleteMeta, getMeta, setMeta } from '../lib/db';
import { readsNotes } from '../interpret/provider';
import type { Availability, Interpreter, NoteReading } from '../interpret/provider';
import { answerFrom, checkRelay } from './interpretationRelay';

const CHOSEN = 'pulse:interpreter';
const ADDRESS = 'pulse:interpreterAddress';
const KEY = 'pulse:interpreterKey';

// ============================================================================
// Where a service of the owner's own may be
// ============================================================================

/**
 * The address a note may be sent to, or null for one it may not.
 *
 * An origin and nothing after it, because the path is the app's to say. And one
 * the page's own policy allows: this origin, or the one this build was made to
 * talk to (`VITE_INTERPRETER_ORIGIN`, unset in every build so far). A browser
 * would refuse any other whatever was saved here. Asking first means the owner
 * is told why, rather than that there is no connection.
 */
export function usableAddress(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.origin !== address) return null;
  if (url.origin === location.origin) return address;
  return url.protocol === 'https:' && url.origin === import.meta.env.VITE_INTERPRETER_ORIGIN ? address : null;
}

async function saved(key: typeof ADDRESS | typeof KEY): Promise<string> {
  const stored = await getMeta<unknown>(key);
  return typeof stored === 'string' ? stored.trim() : '';
}

/** The address and key saved on this device. Empty strings where there is none. */
export async function loadRelay(): Promise<{ address: string; key: string }> {
  const [address, key] = await Promise.all([saved(ADDRESS), saved(KEY)]);
  return { address, key };
}

export async function saveRelay({ address, key }: { address: string; key: string }): Promise<void> {
  await setMeta(ADDRESS, address.trim());
  await setMeta(KEY, key.trim());
}

export async function clearRelay(): Promise<void> {
  await deleteMeta(KEY);
  await deleteMeta(ADDRESS);
}

// ============================================================================
// The providers
// ============================================================================

/** The default. A note is saved, and what it changes is picked by hand. */
export const none: Interpreter = {
  id: 'none',
  label: 'nothing',
  privacy: 'notes are not read. nothing you write is sent anywhere for this.',
  cost: 'nothing.',
  availability: async () => ({ available: true }),
};

export const relay: Interpreter = {
  id: 'relay',
  label: 'your own service',
  privacy:
    'sends the words of each note you save here to a service you run yourself, and that service sends them to openai, with ' +
    'the day and time you began it, the names of the goals notes may change and of the parts of your work morning. a note ' +
    'from before goes only when you tap to have it read, and nothing else from the journal goes at all.',
  cost:
    'openai charges the api account behind your service for every note it reads, by the amount of text in and out. a chatgpt ' +
    'subscription does not by itself pay for it.',
  availability: async (): Promise<Availability> => {
    try {
      const { address, key } = await loadRelay();
      if (address.length === 0) return { available: false, why: 'no service has been set up.' };
      if (usableAddress(address) === null) return { available: false, why: 'this build may not talk to that address.' };
      if (key.length === 0) return { available: false, why: 'add the key for your service first.' };
      return { available: true };
    } catch {
      return { available: false, why: 'this device cannot read its saved settings right now.' };
    }
  },
  check: async () => {
    try {
      const { address, key } = await loadRelay();
      const usable = usableAddress(address);
      return usable === null || key.length === 0 ? 'absent' : await checkRelay(usable, key);
    } catch {
      return 'unconfirmed';
    }
  },
  read: async (request, signal) => {
    let found: { address: string; key: string };
    try {
      found = await loadRelay();
    } catch {
      return { answered: false, why: 'failed' };
    }
    const address = usableAddress(found.address);
    if (address === null || found.key.length === 0) return { answered: false, why: 'key' };
    return answerFrom(address, found.key, request, signal);
  },
};

export const INTERPRETERS: readonly Interpreter[] = [none, openai, claude, relay];

export async function chosenInterpreter(): Promise<Interpreter> {
  const { active, paused } = await pulseSetup();
  if (active === 'openai') return openai;
  if (active === 'claude') return claude;
  if (!paused && await getMeta(CHOSEN) === 'relay') return relay;
  return none;
}

export function chooseInterpreter(interpreter: Interpreter): Promise<void> {
  return setMeta(CHOSEN, interpreter.id);
}

/** The one that can be handed a note right now, or null. Rejects only if this device cannot be asked. */
export async function noteReading(): Promise<NoteReading | null> {
  const chosen = await chosenInterpreter();
  if (!readsNotes(chosen)) return null;
  return (await chosen.availability()).available ? chosen : null;
}
