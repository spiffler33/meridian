/**
 * Synthetic journal events, in the shape the app itself writes.
 *
 * One `FakeDevice` is one device: its own id and its own monotonic `seq`, which
 * is what the fold's order key assumes. Every event carries the envelope's
 * seven fields and no others. The row fields are typed from the product's own
 * row types (types only — nothing in `src/` runs in the test process), so a
 * field renamed there stops compiling here instead of seeding something the
 * app quietly ignores.
 *
 * Times are when the owner did the thing. The event's `ts` and the row's own
 * timestamps agree, as they do when the app writes them.
 */

import { createHash } from 'node:crypto'

import type { JournalEvent } from '../../src/lib/journal'
import type {
  AreaLinkRow,
  AreaReportRow,
  ContextRow,
  DirectionPrefsRow,
  ExchangeRow,
  GoalRow,
} from '../../src/lib/directionRows'
import type {
  DailyEntry,
  Habit,
  Profile,
  PulseCorrection,
  PulseEffect,
  PulseLinks,
  PulseNutrition,
  PulseSignal,
  PulseSpan,
  PulseVocabProposal,
  PulseVocabRow,
  TowerItemRow,
} from '../../src/lib/entities'
import { SINGAPORE, iso } from './instants'

export type { JournalEvent }

/** The coder revision this build is at. A pulse coded lower would be sent off to be coded again. */
export const CODER_REV = 4

/** Everything a coding writes, together, in one enrichment event. */
export interface FakeCoding {
  signal: PulseSignal
  domain?: string | null
  activity?: string | null
  people?: string[]
  span?: PulseSpan
  links?: PulseLinks
  effects?: PulseEffect[]
  vocabProposal?: PulseVocabProposal | null
  nutrition?: PulseNutrition | null
  corrections?: PulseCorrection[]
}

const EMPTY_PREFS: Omit<DirectionPrefsRow, 'id'> = {
  timeZone: SINGAPORE,
  labels: {},
  mapDomains: {},
  mapActivities: {},
  mapCalendars: {},
  mapHabits: {},
  workMorning: null,
  openContextFadeDays: null,
}

export class FakeDevice {
  readonly id: string
  readonly events: JournalEvent[] = []
  private seq = 0

  /** Eight characters of 0-9a-f: the only alphabet a journal file name accepts. */
  constructor(id = 'fade0001') {
    this.id = id
  }

  // --- the envelope ---------------------------------------------------------

  private core(at: number, entity: string, entityId: string) {
    this.seq += 1
    return {
      // Deterministic, so a failing run can be read against the last one.
      id: createHash('sha256').update(`${this.id}/${this.seq}`).digest('hex').slice(0, 32),
      device: this.id,
      seq: this.seq,
      ts: at,
      entity,
      entityId,
    }
  }

  upsert(at: number, entity: string, entityId: string, fields: Record<string, unknown>): this {
    this.events.push({ ...this.core(at, entity, entityId), type: 'upsert', fields })
    return this
  }

  remove(at: number, entity: string, entityId: string): this {
    this.events.push({ ...this.core(at, entity, entityId), type: 'delete' })
    return this
  }

  // --- what existed before Now ----------------------------------------------

  profile(at: number, fields: Partial<Omit<Profile, 'id' | 'claude_api_key'>> = {}): this {
    return this.upsert(at, 'profile', 'profile', {
      created_at: iso(at),
      updated_at: iso(at),
      week_starts_on: 1,
      ...fields,
    })
  }

  habit(at: number, id: string, fields: Pick<Habit, 'label' | 'category'> & Partial<Habit>): this {
    return this.upsert(at, 'habit', id, {
      description: null,
      emoji: null,
      sort_order: 0,
      created_at: iso(at),
      archived_at: null,
      ...fields,
    })
  }

  /** A habit ticked for one local day. */
  tick(at: number, habitId: string, day: string): this {
    return this.upsert(at, 'habitCompletion', `${habitId}:${day}`, {
      habit_id: habitId,
      date: day,
      created_at: iso(at),
    })
  }

  dailyEntry(
    at: number,
    day: string,
    fields: Partial<Pick<DailyEntry, 'focus' | 'reflection' | 'is_holiday'>>
  ): this {
    return this.upsert(at, 'dailyEntry', day, { date: day, created_at: iso(at), updated_at: iso(at), ...fields })
  }

  yearTheme(at: number, year: number, theme: string): this {
    return this.upsert(at, 'yearTheme', String(year), { year, theme })
  }

  towerItem(at: number, id: string, fields: Pick<TowerItemRow, 'text'> & Partial<Omit<TowerItemRow, 'id'>>): this {
    return this.upsert(at, 'towerItem', id, {
      status: 'active',
      waiting_on: null,
      expects_by: null,
      effort: null,
      is_event: false,
      last_touched: iso(at),
      created_at: iso(at),
      done_at: null,
      ...fields,
    })
  }

  /** The same three fields the app's own completion writes. */
  towerDone(at: number, id: string): this {
    return this.upsert(at, 'towerItem', id, { status: 'done', done_at: iso(at), last_touched: iso(at) })
  }

  /** An utterance, as captured: uncoded. */
  pulse(at: number, id: string, text: string): this {
    return this.upsert(at, 'pulse', id, { text, at: iso(at) })
  }

  /** The coder's answer, as its own later event. Never carries the words or the capture time. */
  coded(at: number, id: string, coding: FakeCoding): this {
    return this.upsert(at, 'pulse', id, {
      domain: null,
      activity: null,
      people: [],
      span: { start: iso(at), end: null, approx: false },
      links: { eventId: null },
      effects: [],
      vocabProposal: null,
      corrections: [],
      coderRev: CODER_REV,
      ...coding,
    })
  }

  /** Captured, and coded a moment later. */
  codedPulse(at: number, id: string, text: string, coding: FakeCoding): this {
    return this.pulse(at, id, text).coded(at + 4_000, id, {
      span: { start: iso(at), end: null, approx: false },
      ...coding,
    })
  }

  pulseVocab(at: number, fields: Omit<PulseVocabRow, 'id'>): this {
    return this.upsert(at, 'pulseVocab', 'vocab', { ...fields })
  }

  readItem(at: number, surface: string, key: string): this {
    return this.upsert(at, 'readItem', `${surface}:${key}`, { read_at: iso(at) })
  }

  // --- Meridian 2027's six --------------------------------------------------

  directionPrefs(at: number, fields: Partial<Omit<DirectionPrefsRow, 'id'>>): this {
    return this.upsert(at, 'directionPrefs', 'direction', { ...EMPTY_PREFS, ...fields })
  }

  goal(at: number, id: string, fields: Pick<GoalRow, 'area' | 'text'> & Partial<Omit<GoalRow, 'id'>>): this {
    const row: Omit<GoalRow, 'id'> = {
      kind: 'wish',
      cadence: null,
      limit: null,
      window: null,
      counts: null,
      intentionYear: null,
      active: true,
      source: 'direction',
      sourceRef: null,
      at: iso(at),
      ...fields,
    }
    return this.upsert(at, 'goal', id, row)
  }

  context(
    at: number,
    id: string,
    fields: Pick<ContextRow, 'label' | 'startAt' | 'startDay'> & Partial<Omit<ContextRow, 'id'>>
  ): this {
    const row: Omit<ContextRow, 'id'> = {
      heading: null,
      endAt: null,
      endDay: null,
      zone: SINGAPORE,
      areas: [],
      window: null,
      effect: 'protect',
      strength: 'soft',
      pinned: false,
      affirmedAt: iso(at),
      endedAt: null,
      source: 'direction',
      sourceRef: null,
      createdAt: iso(at),
      ...fields,
    }
    return this.upsert(at, 'context', id, row)
  }

  /** `ref` is the linked record's own ref and becomes the entity id: `tower:<id>`, `pulse:<id>`. */
  areaLink(
    at: number,
    ref: string,
    fields: Pick<AreaLinkRow, 'areas'> & Partial<Omit<AreaLinkRow, 'id' | 'hasAreas'>>
  ): this {
    // `hasAreas` is derived by the app's reader and never stored, so it is not a field to write.
    const row: Omit<AreaLinkRow, 'id' | 'hasAreas'> = {
      dueAt: null,
      estimateMin: null,
      pinned: false,
      at: iso(at),
      ...fields,
    }
    return this.upsert(at, 'areaLink', ref, row)
  }

  areaReport(
    at: number,
    id: string,
    fields: Pick<AreaReportRow, 'areas' | 'day'> & Partial<Omit<AreaReportRow, 'id'>>
  ): this {
    const row: Omit<AreaReportRow, 'id'> = {
      stance: null,
      morningPart: null,
      at: iso(at),
      note: null,
      sourceRef: null,
      ...fields,
    }
    return this.upsert(at, 'areaReport', id, row)
  }

  exchange(
    at: number,
    origin: string,
    originId: string,
    fields: Pick<ExchangeRow, 'type' | 'payload'> & Partial<Omit<ExchangeRow, 'id' | 'origin' | 'originId'>>
  ): this {
    const row: Omit<ExchangeRow, 'id'> = {
      origin,
      originId,
      revision: 1,
      status: 'applied',
      occurredAt: null,
      zone: SINGAPORE,
      expiresAt: null,
      correlationId: null,
      decidedAt: iso(at),
      doneAt: null,
      ...fields,
    }
    return this.upsert(at, 'exchange', `${origin}:${originId}`, row)
  }
}

export interface JournalFile {
  path: string
  text: string
}

/**
 * The events as the files GitHub would hold: one per device per UTC month, in
 * the order each device wrote them.
 *
 * The app files a line under the month it is *appended* in. For an event pushed
 * when it happened, which is all this builds, that is the month of its `ts`.
 */
export function journalFiles(events: readonly JournalEvent[]): JournalFile[] {
  const files = new Map<string, string[]>()
  const ordered = [...events].sort((a, b) => (a.device === b.device ? a.seq - b.seq : a.device < b.device ? -1 : 1))
  for (const event of ordered) {
    const path = `journal/${iso(event.ts).slice(0, 7)}.${event.device}.jsonl`
    const lines = files.get(path) ?? []
    lines.push(JSON.stringify(event))
    files.set(path, lines)
  }
  return [...files].map(([path, lines]) => ({ path, text: `${lines.join('\n')}\n` }))
}
