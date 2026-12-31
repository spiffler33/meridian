/**
 * How an envelope gets in and out.
 *
 * One small interface, so that the inbox, the handoff and the screens do not
 * know or care what is on the other side. Tonight the other side is the owner:
 * they paste something in, and they share something out. That is the whole of
 * what is connected.
 *
 * Every adapter carries `proof`, one honest sentence about how far its path has
 * actually been exercised, to be shown wherever the adapter is named. An
 * adapter that has only ever talked to a test says so.
 *
 * A relay adapter exists in `cloudflare.ts`. It is not exported from here and
 * nothing in the app imports it.
 */

import { parseBatch } from './envelope';
import type { BatchParse, Envelope, OutboundEnvelope } from './envelope';
import { shareText } from './handoff';
import type { SharePort } from './handoff';

/**
 *  - `disabled`   — this path has not been switched on;
 *  - `cancelled`  — the owner stopped;
 *  - `auth`       — the other side does not know us;
 *  - `offline`    — it could not be reached;
 *  - `ratelimit`  — it asked us to wait;
 *  - `refused`    — it understood and said no;
 *  - `unreadable` — something arrived and it was not an exchange.
 */
export type ExchangeFailureKind =
  | 'disabled'
  | 'cancelled'
  | 'auth'
  | 'offline'
  | 'ratelimit'
  | 'refused'
  | 'unreadable';

/** A failure as a value. Nothing in an exchange is worth taking the app down for. */
export type ExchangeFailure = {
  ok: false;
  kind: ExchangeFailureKind;
  /** Safe to show and to log: never a payload, an address or a key. */
  message: string;
};

export type Pulled = { ok: true; batch: BatchParse } | ExchangeFailure;

/** `accepted` is a relay acknowledging receipt. It is still not "sent": nobody has read it. */
export type Pushed = { ok: true; outcome: 'shared' | 'copied' | 'accepted' } | ExchangeFailure;

export type Outgoing = { text: string; envelope: OutboundEnvelope };

export interface ExchangeAdapter {
  readonly name: 'manual' | 'synthetic' | 'cloudflare';
  readonly proof: string;
  /** Whatever is waiting. Applies nothing: it goes to the inbox, and then to the owner. */
  pull(): Promise<Pulled>;
  /** Something the owner has already read and approved. */
  push(outgoing: Outgoing): Promise<Pushed>;
  /**
   * The owner has decided about this one, so whatever carried it can let go of
   * its words. Best effort, and absent where there is nothing to let go of: a
   * copy that comes again is recognised by its receipt either way.
   */
  acknowledge?(envelope: Envelope): Promise<void>;
}

export function failure(kind: ExchangeFailureKind, message: string): ExchangeFailure {
  return { ok: false, kind, message };
}

function pulled(text: string): Pulled {
  const batch = parseBatch(text);
  return batch.error === null ? { ok: true, batch } : failure('unreadable', batch.error);
}

/**
 * The owner is the transport: they paste or pick a file, and they share or copy.
 *
 * No network, no account and nothing stored. `read` answers the pasted text or
 * the file's, or null when the owner thought better of it.
 */
export class ManualAdapter implements ExchangeAdapter {
  readonly name = 'manual';
  readonly proof = 'You carry it: paste in, share or copy out. Nothing is connected.';
  private readonly read: () => Promise<string | null>;
  private readonly port: SharePort | undefined;

  constructor(options: { read: () => Promise<string | null>; port?: SharePort }) {
    this.read = options.read;
    this.port = options.port;
  }

  async pull(): Promise<Pulled> {
    let text: string | null;
    try {
      text = await this.read();
    } catch {
      return failure('unreadable', 'that could not be read');
    }
    return text === null ? failure('cancelled', 'nothing was brought in') : pulled(text);
  }

  async push({ text }: Outgoing): Promise<Pushed> {
    const outcome = await shareText(text, this.port);
    if (outcome === 'shared' || outcome === 'copied') return { ok: true, outcome };
    return outcome === 'cancelled'
      ? failure('cancelled', 'not shared')
      : failure('refused', 'this device could not share or copy it');
  }
}

/** One scripted answer: what arrives, or how it fails. */
export type SyntheticStep = { items: readonly unknown[] } | { fails: ExchangeFailureKind };

/**
 * A made-up assistant, for tests and for demonstration data.
 *
 * It goes through the same text and the same parser as everything else, so what
 * it proves is the contract. It proves nothing about any real assistant.
 */
export class SyntheticAdapter implements ExchangeAdapter {
  readonly name = 'synthetic';
  readonly proof = 'A made-up assistant, for tests. No real one has been spoken to.';
  /** Everything handed to it, oldest first. */
  readonly received: OutboundEnvelope[] = [];
  private readonly script: SyntheticStep[];

  constructor(script: readonly SyntheticStep[]) {
    this.script = [...script];
  }

  async pull(): Promise<Pulled> {
    const step = this.script.shift();
    if (step === undefined) return { ok: true, batch: { envelopes: [], refused: [], error: null } };
    if ('fails' in step) return failure(step.fails, `a scripted failure: ${step.fails}`);
    return pulled(JSON.stringify(step.items));
  }

  async push({ envelope }: Outgoing): Promise<Pushed> {
    this.received.push(envelope);
    return { ok: true, outcome: 'accepted' };
  }
}
