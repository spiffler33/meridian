/**
 * The manual exchange, in the shape the Direction screen asks for.
 *
 * `src/exchange/` is the contract: the envelope, the inbox, the hand-off. The
 * Direction screen speaks a smaller language — lines it can tick, items it can
 * accept — and this file is the whole translation between the two. It decides
 * nothing of its own: every verdict is the inbox's, every word of a summary is
 * the hand-off's, and nothing is written except through `applyInbound`, which
 * judges each item again at the moment it is accepted.
 *
 * The transport is the owner. Text is pasted in; text is shared or copied out.
 * No adapter that reaches a network is constructed here, or anywhere in the
 * app.
 */

import type { Area, ProjectionInput } from '../direction/types';
import { parseBatch } from '../exchange/envelope';
import type { BatchParse } from '../exchange/envelope';
import { buildHandoff, shareText } from '../exchange/handoff';
import type { SharePort } from '../exchange/handoff';
import { applyInbound, classifyInbox, previewInbox } from '../exchange/inbox';
import type { InboxLine, InboxVerdict } from '../exchange/inbox';
import { readExchangeRows } from '../lib/directionRows';
import type {
  HandoffDraft,
  InboundItem,
  InboundPreview,
  InboundVerdict,
  ShareOutcome,
} from '../views/direction/gateway';

export interface ExchangePorts {
  /**
   * The facts as they stand now, read through the ordinary readers. Reading
   * them also brings the session up, so the receipts read after it are the
   * stored ones.
   */
  input: () => Promise<ProjectionInput>;
  /** What this device offers for sharing. Defaults to the browser's own. */
  share?: SharePort;
}

export interface ManualExchange {
  buildHandoff: (range: 'day' | 'week') => Promise<HandoffDraft>;
  shareHandoff: (text: string) => Promise<ShareOutcome>;
  previewInbound: (text: string) => Promise<InboundPreview>;
  applyInbound: (token: string, acceptedIds: string[]) => Promise<void>;
}

/** How many previews are remembered. A token older than that no longer names anything. */
const KEPT_PREVIEWS = 4;

/**
 * The inbox's verdicts, in the screen's vocabulary. A later version of
 * something already accepted is, to the owner, simply something new to accept;
 * what it replaces is said in its detail.
 */
const VERDICTS: Readonly<Record<InboxVerdict, InboundVerdict>> = {
  new: 'new',
  superseding: 'new',
  duplicate: 'duplicate',
  stale: 'stale',
  expired: 'expired',
  echo: 'echo',
  cancelled: 'cancelled',
  ambiguous: 'ambiguous',
};

function sentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return trimmed;
  const first = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  const last = first.charAt(first.length - 1);
  return last === '.' || last === '?' || last === '!' ? first : `${first}.`;
}

/** Unique within a preview even when a list repeats an entry: its place comes first. */
function itemId(line: Pick<InboxLine, 'at' | 'key'>): string {
  return `${line.at}:${line.key}`;
}

function detailOf(line: InboxLine, accepts: boolean): string | null {
  const parts: string[] = [];
  if (line.detail.length > 0) parts.push(line.detail);
  if (line.verdict === 'ambiguous') {
    // The question, and what a tick answers. Ticking it is the owner's answer.
    parts.push(line.reason);
    const accept = line.choices.find((choice) => choice.id === 'accept');
    if (accept !== undefined) parts.push(`Ticking it: ${accept.label}`);
  } else if (accepts) {
    if (line.before !== null && line.before.length > 0) parts.unshift(`Replaces: ${line.before}`);
    if (line.effect !== null) parts.push(line.effect);
  } else {
    parts.push(line.reason);
  }
  parts.push(`From ${line.from}`);
  return parts.length === 0 ? null : parts.join(' · ');
}

function toItem(line: InboxLine): InboundItem {
  const accepts = line.choices.some((choice) => choice.id === 'accept');
  return {
    id: itemId(line),
    summary: `${line.kind}: ${line.title}`,
    verdict: VERDICTS[line.verdict],
    detail: detailOf(line, accepts),
    acceptable: accepts,
  };
}

/**
 * An entry that is not an exchange item, as a row of its own.
 *
 * It names the field and the rule and never repeats the value: what could not
 * be read is exactly what must not be echoed onto the screen as if it had been.
 */
function refusedItems(batch: BatchParse): InboundItem[] {
  return batch.refused.map(({ at, errors }) => ({
    id: `${at}:unreadable`,
    summary: `Entry ${at + 1} of the list`,
    verdict: 'unreadable',
    detail:
      errors.length === 0
        ? null
        : errors
            .slice(0, 3)
            .map((issue) => (issue.path.length > 0 ? `${issue.path} ${issue.message}` : issue.message))
            .join(' · '),
    acceptable: false,
  }));
}

export function createManualExchange(ports: ExchangePorts): ManualExchange {
  const previews = new Map<string, InboxLine[]>();
  let previewSeq = 0;

  return {
    async buildHandoff(range) {
      const handoff = buildHandoff(await ports.input(), { span: range });
      return {
        // The words of a line are exactly what would be shared. What the
        // hand-off withholds by default — titles, private names — stays
        // withheld: this screen offers no way to put it back, so nobody can
        // put it back by accident.
        lines: handoff.lines.map(({ id, text, included }) => ({ id, text, included })),
        question: '',
      };
    },

    shareHandoff(text) {
      // Not async, and nothing awaited before the call: a share sheet will not
      // open unless it is reached synchronously from the owner's tap.
      return shareText(text, ports.share);
    },

    async previewInbound(text) {
      const batch = parseBatch(text);
      if (batch.error !== null) return { ok: false, error: sentence(batch.error) };

      const input = await ports.input();
      const { timeZone, labels } = input.profile.preferences;
      const names = labels as Readonly<Record<Area, string>>;
      const lines = previewInbox({
        receipts: readExchangeRows(),
        batch: batch.envelopes,
        nowMs: input.nowMs,
        timeZone,
        names,
      });

      previewSeq += 1;
      const token = `inbound-${previewSeq}`;
      previews.set(token, lines);
      while (previews.size > KEPT_PREVIEWS) {
        const oldest = previews.keys().next();
        if (oldest.done === true) break;
        previews.delete(oldest.value);
      }

      const items = [...lines.map(toItem), ...refusedItems(batch)];
      return { ok: true, token, items };
    },

    async applyInbound(token, acceptedIds) {
      const lines = previews.get(token);
      if (lines === undefined) throw new Error('that preview is no longer held; look at it again');

      // In the list's own order, so that an item and a correction to it, both
      // ticked, are taken in the order they were written.
      const wanted = new Set(acceptedIds);
      const chosen = lines.filter((line) => wanted.has(itemId(line)));
      if (chosen.length !== wanted.size) throw new Error('that preview does not hold everything that was ticked');

      // Before anything is written: is every ticked item still something that
      // can be accepted? Twice over. Against the whole list, in case the other
      // device answered one in the meantime; and against the ticked items
      // alone, because a correction is only acceptable with the item it
      // corrects — already here, or ticked beside it. Applying half a
      // screenful would leave the owner unsure which half, so on either
      // failure nothing is written and they look again.
      const { nowMs } = await ports.input();
      const receipts = readExchangeRows();
      const stillOffered = (batch: InboxLine[]) => {
        const judged = classifyInbox({ receipts, batch: batch.map((line) => line.envelope), nowMs });
        return chosen.every((line) => {
          const now = judged[batch.indexOf(line)];
          return now !== undefined && now.choices.some((choice) => choice.id === 'accept');
        });
      };
      if (!stillOffered(lines)) throw new Error('one of these has been answered since; look at the list again');
      if (!stillOffered(chosen)) throw new Error('a correction needs the item it corrects; tick that too');

      for (const line of chosen) {
        const outcome = await applyInbound(line.envelope, {
          nowMs: Date.now(),
          // A tick on an item that asks a question is the answer to it: its
          // row said what ticking does.
          ...(line.verdict === 'ambiguous' ? { answer: 'accept' as const } : {}),
        });
        if (outcome.status === 'refused') throw new Error(`could not be accepted: ${outcome.reason}`);
      }
      previews.delete(token);
    },
  };
}
