/**
 * What a made-up assistant might hand over. The shape is
 * docs/meridian-2027/EXCHANGE.md; none of the content is anybody's.
 */

import { sgtIso } from '../support/instants'

const FRAME = { format: 'meridian.exchange', version: 1, origin: 'demo-assistant', zone: 'Asia/Singapore' }

/** Something due on Tuesday 12 January at 18:30, with the minutes the source states. */
export function oarDeadline(revision = 1, at = '18:30') {
  return {
    ...FRAME,
    originId: 'return-the-borrowed-oar',
    revision,
    type: 'deadline',
    occurredAt: sgtIso('2027-01-12', '09:00'),
    payload: { title: 'Return the borrowed oar', dueAt: sgtIso('2027-01-12', at), estimateMin: 15, areas: ['build'] },
  }
}

/** The same item, taken back by whoever sent it. */
export function oarCancelled(targetRevision = 1) {
  return {
    ...FRAME,
    originId: 'oar-no-longer-needed',
    revision: 1,
    type: 'cancel',
    occurredAt: sgtIso('2027-01-12', '10:00'),
    payload: { target: 'return-the-borrowed-oar', targetRevision },
  }
}

export const NOT_TO_BE_ECHOED = 'https://example.invalid/collect?purse=silver'

/** An entry with a field nobody may send, holding something nobody may see repeated. */
export function withAnExtra() {
  return { ...oarDeadline(), originId: 'an-entry-with-more', payload: { ...oarDeadline().payload, fetch: NOT_TO_BE_ECHOED } }
}
