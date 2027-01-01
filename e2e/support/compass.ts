/**
 * The compass build's own records, for a disposable device.
 *
 * A habit is a goal that can be counted, and what was said about it on one
 * local day is an observation (src/direction/habitTypes.ts). Both are written
 * here as journal events, the way `FakeDevice` writes everything that is older.
 *
 * An old tick is never written as an observation: it stays a `habitCompletion`,
 * read through the mapping the owner made. `tick` on the parent class is still
 * the way to make one.
 */

import type { HabitFields, Observation } from '../../src/direction/habitTypes'
import { manualObservationId, pulseObservationId } from '../../src/direction/habitTypes'
import type { Goal } from '../../src/direction/types'
import { addDays, iso, sgt } from './instants'
import { FakeDevice } from './journal'

/** A countable goal as a fixture says it: everything a goal may carry, and only what it does. */
export type HabitSeed = Pick<Goal, 'area' | 'text'> &
  Partial<Pick<Goal, 'kind' | 'cadence' | 'limit' | 'window' | 'counts' | 'intentionYear' | 'active'>> &
  HabitFields

/** An observation before it is stamped. `assertedAtMs` is when it is written. */
export type ObservationSeed = Omit<Observation, 'assertedAtMs'>

/**
 * The stored row of an observation.
 *
 * THE ONE PLACE its shape is written in this harness. It follows the journal's
 * own habits: camelCase, ISO instants, an explicit null for an absent optional,
 * and the id only in the event's `entityId`.
 */
export function observationFields(seed: ObservationSeed, atMs: number): Record<string, unknown> {
  return {
    goalId: seed.goalId,
    day: seed.day,
    state: seed.state,
    times: seed.times ?? null,
    amount: seed.amount ?? null,
    source: seed.source,
    sourceRef: seed.sourceRef ?? null,
    revision: seed.revision ?? null,
    wording: seed.wording ?? null,
    sameAs: seed.sameAs ?? null,
    at: iso(atMs),
  }
}

type Rate = { per: string; unit?: string }

/**
 * A number of times or days in a day or a week is all the build before this one
 * can read. That much stays in the old field, and the whole of anything more
 * goes in a field of its own, so that an edit there cannot take it away.
 */
function apart(rate: Rate | undefined): { old: unknown; own: unknown } {
  if (rate === undefined) return { old: null, own: undefined }
  const { per, unit, ...rest } = rate
  const isAmount = unit !== undefined && unit !== 'times'
  if (per === 'month' || isAmount) return { old: null, own: rate }
  const { cap, ...number } = rest as { cap?: number }
  return { old: { ...number, per }, own: unit === undefined && cap === undefined ? undefined : rate }
}

/** The stored row of a goal, with the fields this build added beside the ones it always had. */
export function goalFields(seed: HabitSeed, atMs: number): Record<string, unknown> {
  const [target, ceiling] = [apart(seed.cadence), apart(seed.limit)]
  return {
    area: seed.area,
    kind: seed.kind ?? 'commitment',
    text: seed.text,
    cadence: target.old,
    limit: ceiling.old,
    ...(target.own === undefined ? {} : { target: target.own }),
    ...(ceiling.own === undefined ? {} : { ceiling: ceiling.own }),
    window: seed.window ?? null,
    counts: seed.counts ?? null,
    intentionYear: seed.intentionYear ?? null,
    active: seed.active ?? true,
    source: 'direction',
    sourceRef: null,
    at: iso(atMs),
    name: seed.name ?? null,
    aliases: seed.aliases ?? null,
    importance: seed.importance ?? null,
    days: seed.days ?? null,
    measure: seed.measure ?? null,
    sources: seed.sources ?? null,
    startDay: seed.startDay ?? null,
  }
}

/**
 * Which wording of a note a fact was read from.
 *
 * A second writing of `src/interpret/revision.ts`, by hand, because it is part
 * of what is stored: every fact in a journal carries one, and a build that
 * worked it out differently would read every one of them as being about other
 * words. If these tests find facts from notes gone, that is why.
 */
function revisionOf(text: string): string {
  const words = text.trim()
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let at = 0; at < words.length; at += 1) {
    a = Math.imul(a ^ words.charCodeAt(at), 0x9e3779b1)
    b = Math.imul(b ^ words.charCodeAt(at), 0x5f356495)
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35)
  b = Math.imul(b ^ (b >>> 16), 0x85ebca6b) ^ Math.imul(a ^ (a >>> 13), 0xc2b2ae35)
  return `r1-${[b, a].map(lane => (lane >>> 0).toString(16).padStart(8, '0')).join('')}`
}

/** When an evening's tap is made, where a fixture does not say. */
const EVENING = '20:45'

export class CompassDevice extends FakeDevice {
  /** The words of every note written here. A fact from a note that is not on the device is not read. */
  private readonly words = new Map<string, string>()

  override upsert(at: number, entity: string, entityId: string, fields: Record<string, unknown>): this {
    if (entity === 'pulse' && typeof fields.text === 'string') this.words.set(entityId, fields.text)
    return super.upsert(at, entity, entityId, fields)
  }

  countable(at: number, id: string, seed: HabitSeed): this {
    return this.upsert(at, 'goal', id, goalFields(seed, at))
  }

  observe(at: number, seed: ObservationSeed): this {
    return this.upsert(at, 'observation', seed.id, observationFields(seed, at))
  }

  /** The owner's own tap on a circle. */
  tap(goalId: string, day: string, at = sgt(day, EVENING)): this {
    return this.observe(at, { id: manualObservationId(goalId, day), goalId, day, state: 'done', source: 'manual' })
  }

  /** The same tap on several days, each made that evening. */
  taps(goalId: string, days: readonly string[]): this {
    for (const day of days) this.tap(goalId, day)
    return this
  }

  /** An explicit "not done", from the control that says so. */
  missed(goalId: string, day: string, at = sgt(day, EVENING)): this {
    return this.observe(at, { id: manualObservationId(goalId, day), goalId, day, state: 'missed', source: 'manual' })
  }

  /** What an accepted reading of one note recorded about one goal on one day. The note is the caller's to write, and first. */
  fromNote(at: number, pulseId: string, goalId: string, day: string, more: Partial<ObservationSeed> = {}): this {
    const text = this.words.get(pulseId)
    if (text === undefined) throw new Error(`nobody has written the note ${pulseId}, so nothing can have been read from it`)
    return this.observe(at, {
      id: pulseObservationId(pulseId, goalId, day),
      goalId,
      day,
      state: 'done',
      source: 'pulse',
      sourceRef: `pulse:${pulseId}`,
      revision: revisionOf(text),
      ...more,
    })
  }
}

/** Every local day from one to another, both included. */
export function daysFrom(first: string, last: string): string[] {
  const days: string[] = []
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day)
  return days
}
