/**
 * The service that reads a note, standing in for itself.
 *
 * It understands nothing. A test says which reading belongs to which words,
 * word for word, and anything it was not told about is answered as a service
 * that could make nothing of it. What is tested through this is the app's side:
 * that two different readings of two sentences have two different effects, that
 * a late one or a wrong one or one about somebody else's goal has none, and
 * that nothing is asked twice. How well a real service reads is not tested here
 * and never can be: a request to one is charged for, and none is ever made.
 *
 * Readings are written in this file's own plain shape (`Reading`). One function
 * (`support/protocol`) turns them into what the app expects on the wire, so
 * that when the contract moves, that is the only place that has to.
 */

import type { WireAnswer, WireHandler, WireRequest } from './wire'

/** One thing the words say about one goal. */
export interface Stated {
  goalId: string
  /** The days they name, one by one. */
  days?: readonly string[]
  /** Or every day of a stretch, both ends included, because they say every day of it. With neither, it was "recently". */
  every?: readonly [first: string, last: string]
  /** Left out, it happened. `missed` is an express "did not", and for a ceiling a clear day. */
  state?: 'done' | 'missed'
  times?: number
  amount?: { value: number; unit: string; quality: 'stated' | 'estimated' | 'corrected'; total?: boolean }
  /** The part of the sentence it came from. */
  wording?: string
  /** False when the words only make it likely. Nothing unsure may be recorded without being asked about. */
  sure?: boolean
  /** Other goals the same words could be about. */
  orPerhaps?: readonly string[]
}

/** Something the words only intend. Never a thing that happened. */
export interface Intended {
  goalId?: string
  day?: string
  wording: string
}

/** A stretch of days the words describe. Only ever a proposal. */
export interface Described {
  label: string
  from: string
  through?: string
  areas: readonly string[]
  effect: 'protect' | 'emphasise' | 'ease'
  wording: string
}

/** A change to something the owner has undertaken. Only ever a proposal, and which one it is is the owner's to say. */
export interface Undertaking {
  change: 'finished' | 'new' | 'moved'
  title: string
  dueDay?: string
  /** `17:00`, when the words give a time. */
  dueTime?: string
  wording: string
}

/** A thing or a person that is only named. Naming somebody is never proof of time spent with them. */
export interface Mentioned {
  goalId: string
  day?: string
  wording: string
}

export interface Reading {
  stated?: readonly Stated[]
  mentioned?: readonly Mentioned[]
  intended?: readonly Intended[]
  /** Parts of the work morning the words say are covered, or `all`. */
  morning?: readonly string[]
  contexts?: readonly Described[]
  undertakings?: readonly Undertaking[]
}

/** What the app sent about one note. */
export interface SentNote {
  noteId: string
  /** Which wording of it this is. */
  revision: string
  text: string
  /** The local day it was made on. */
  day: string
}

/** What to answer about some words: what they mean, or an answer that is the trouble itself. */
export type Answer = Reading | WireAnswer | ((note: SentNote) => WireAnswer)

export interface Protocol {
  /** Put this in the way of whatever the app sends to be read. */
  listen: (handler: WireHandler) => void
  /** The note in a request, or the refusal a real service would give instead of reading it. */
  noteIn: (request: WireRequest) => SentNote | WireAnswer
  /** One reading, as the service would write it. */
  reply: (note: SentNote, reading: Reading) => WireAnswer
  /** What the device holds when the owner has switched this service on. */
  switchedOn: Readonly<Record<string, unknown>>
}

export class FakeInterpreter {
  /** Every request that reached it, in order. Each one would have been charged for. */
  readonly asked: { request: WireRequest; text: string }[] = []
  /** For a scenario's `meta`: the service switched on, on this device. */
  readonly switchedOn: Protocol['switchedOn']

  private readonly answers = new Map<string, Answer>()
  private readonly waiting: { text: string; release: () => void }[] = []
  private holding = false

  constructor(protocol: Protocol) {
    this.switchedOn = protocol.switchedOn
    protocol.listen(async request => {
      const note = protocol.noteIn(request)
      if (!('noteId' in note)) {
        this.asked.push({ request, text: '' })
        return note
      }
      const { text } = note
      this.asked.push({ request, text })
      if (this.holding) await new Promise<void>(release => this.waiting.push({ text, release }))
      const answer = this.answers.get(text) ?? {}
      if (typeof answer === 'function') return answer(note)
      return 'status' in answer ? answer : protocol.reply(note, answer)
    })
  }

  /** These words, exactly, mean this. Or get this answer, when the answer is the trouble. */
  when(text: string, answer: Answer): this {
    this.answers.set(text, answer)
    return this
  }

  /** From now on every answer waits for `release`. */
  hold(): void {
    this.holding = true
  }

  /** Let the answer about these words go, whatever order they were asked in. */
  release(text: string): void {
    const at = this.waiting.findIndex(one => one.text === text)
    if (at === -1) throw new Error(`nobody has asked about "${text}" and is still waiting`)
    this.waiting.splice(at, 1)[0].release()
  }

  /** How many answers are being held back. */
  get held(): number {
    return this.waiting.length
  }

  timesAsked(text?: string): number {
    return this.asked.filter(one => text === undefined || one.text === text).length
  }
}
