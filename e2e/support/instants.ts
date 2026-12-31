/**
 * Singapore wall-clock times as instants.
 *
 * The walkthrough is written in Asia/Singapore and so is every fixture. The
 * offset is a constant, not a lookup: Singapore has kept +08:00 without DST
 * since 1982, so writing it down here means a fixture's arithmetic never
 * depends on the machine the tests run on — and never on the same `Intl` calls
 * the app is being tested for.
 */

export const SINGAPORE = 'Asia/Singapore'

const OFFSET = '+08:00'
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** `sgt('2027-01-12', '14:15')` → epoch ms. */
export function sgt(day: string, time = '00:00'): number {
  const at = Date.parse(`${day}T${time}:00${OFFSET}`)
  if (!Number.isFinite(at)) throw new Error(`not a Singapore wall-clock time: ${day} ${time}`)
  return at
}

export function iso(atMs: number): string {
  return new Date(atMs).toISOString()
}

/** `sgtIso('2027-01-12', '17:00')` → `2027-01-12T09:00:00.000Z` */
export function sgtIso(day: string, time = '00:00'): string {
  return iso(sgt(day, time))
}

/** The Singapore calendar date an instant falls on. */
export function sgtDay(atMs: number): string {
  return iso(atMs + 8 * HOUR).slice(0, 10)
}

/** The Singapore clock time of an instant, `HH:MM`. */
export function sgtTime(atMs: number): string {
  return iso(atMs + 8 * HOUR).slice(11, 16)
}

export function addDays(day: string, count: number): string {
  return sgtDay(sgt(day, '12:00') + count * DAY)
}
