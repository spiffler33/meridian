/**
 * Habits inside a light, as somebody using them would name their parts.
 *
 * Found by role and accessible name like everything else here, so a spec that
 * passes has also shown that a screen reader could do the same. What a control
 * is CALLED is decided in this one file: the specs say "check Swim" and never
 * how the button is worded.
 *
 * The words for a day come from the contract (`DAY_STATUS_WORDS`), because a
 * day that is done, not done, unknown, off or still to come has to be told apart
 * by a name and never by a colour alone.
 */

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { DAY_STATUS_WORDS } from '../../src/direction/habitTypes'
import type { DayStatus } from '../../src/direction/habitTypes'
import { sceneReady } from './scene'
import type { AreaLabel } from './scene'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** `2027-01-09` however it is spoken: "9 January", "Sat 9 Jan", "Saturday, 9 January 2027". */
export function spokenDay(day: string): RegExp {
  const [, month, date] = day.split('-').map(Number)
  const name = MONTHS[month - 1]
  return new RegExp(`(^|[^\\d])${date} ${name.slice(0, 3)}(${name.slice(3)})?\\b`)
}

/** Two taps closer together than this are one tap to the app, so a second thought waits longer. */
const SECOND_THOUGHT_MS = 500

/** Somebody's own words, inside a pattern. */
export const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export interface HabitRow {
  /** The whole line: its name, what it says about itself, and its circle. */
  line: Locator
  /** What checks today, and takes that back. Its name goes on saying what is known until the write has landed. */
  circle: Locator
  /** Opens the month. */
  name: Locator
}

export interface LightSheet {
  sheet: Locator
  row: (habit: string) => HabitRow
  /** Check today off, and wait until it says so. */
  check: (habit: string) => Promise<void>
  /** Take the owner's own check back, and wait until it says so. */
  undo: (habit: string) => Promise<void>
  /** Open one habit's own month. */
  month: (habit: string) => Promise<Month>
  /** What the sheet says about the week, one tap further where the area has habits. */
  thisWeek: () => Promise<void>
  close: () => Promise<void>
}

export interface Month {
  sheet: Locator
  /** One local day of the month showing, by its date. */
  day: (day: string) => Locator
  previous: Locator
  next: Locator
  /** What a day is called, as one of the contract's five. */
  status: (day: string) => Promise<DayStatus>
  /** The month as a list of the days in each status, for comparing whole months at once. */
  days: (days: readonly string[]) => Promise<Record<DayStatus, string[]>>
  /** Choose a day in the grid, and get the circle that belongs to it. */
  choose: (day: string) => Promise<Locator>
  /** Check one day of the month off, or take the owner's own check of it back. Not for a ceiling, whose circle says the day was clear. */
  check: (day: string) => Promise<void>
  undo: (day: string) => Promise<void>
  /** Say the other thing, with the control that says so: that it was not done, or of a ceiling that it happened. */
  sayOther: (day: string) => Promise<void>
  back: () => Promise<void>
}

/**
 * A ceiling's days are not "done": it happened on them, or they were expressly
 * clear. Its circle asks the second, so a checked one is a day recorded as
 * `missed`: nothing of it took place.
 */
const ABOUT_A_CEILING: [DayStatus, string][] = [
  ['confirmed', 'it happened'],
  ['missed', 'clear'],
]
const STATUSES = [...(Object.entries(DAY_STATUS_WORDS) as [DayStatus, string][]), ...ABOUT_A_CEILING]
/** Longest first: "not done" and "not yet" must not be read as "done". */
const BY_LENGTH = [...STATUSES].sort(([, a], [, b]) => b.length - a.length)

/** Which of the five an accessible name ends up saying. */
export function statusIn(name: string): DayStatus | null {
  const said = name.toLowerCase()
  // Something, and not enough to settle it: "6 of 10 pages recorded".
  if (/\d of \d+ .* recorded$/.test(said)) return 'unknown'
  return BY_LENGTH.find(([, words]) => said.includes(words))?.[0] ?? null
}

function monthOf(page: Page, habit: string): Month {
  const sheet = page.getByRole('dialog', { name: habit, exact: true })
  const grid = sheet.getByRole('grid')
  const day = (date: string) => {
    const name = spokenDay(date)
    // A day that has not come is a cell with no button in it.
    return grid.getByRole('button', { name }).or(grid.getByRole('gridcell', { name, disabled: true })).first()
  }
  const status = async (date: string) => {
    const name = (await day(date).getAttribute('aria-label')) ?? (await day(date).innerText())
    const found = statusIn(name)
    if (found === null) throw new Error(`${date} is called "${name}", which is none of the five things a day can be`)
    return found
  }
  const choose = async (date: string) => {
    const isToday = (await day(date).getAttribute('aria-current')) === 'date'
    await day(date).click()
    const circle = sheet.getByRole('checkbox', { name: isToday ? /\btoday$/ : spokenDay(date) })
    await expect(circle).toHaveCount(1)
    return circle
  }
  const turn = async (date: string, checked: boolean) => {
    const circle = await choose(date)
    await expect(circle, `${date}, before it is tapped`).toBeChecked({ checked: !checked })
    await page.waitForTimeout(SECOND_THOUGHT_MS)
    await circle.click()
    await expect(circle).toBeChecked({ checked })
    await expect.poll(async () => (await status(date)) === 'confirmed').toBe(checked)
  }
  return {
    sheet,
    day,
    previous: sheet.getByRole('button', { name: /^back to /i }),
    next: sheet.getByRole('button', { name: /^on to /i }),
    status,
    days: async dates => {
      const found: Record<DayStatus, string[]> = { confirmed: [], missed: [], excused: [], unknown: [], future: [] }
      for (const date of dates) found[await status(date)].push(date)
      return found
    },
    choose,
    check: date => turn(date, true),
    undo: date => turn(date, false),
    sayOther: async date => {
      await choose(date)
      const before = await status(date)
      await sheet.getByRole('button', { name: /^(not done|it happened), /i }).click()
      await expect.poll(() => status(date)).not.toBe(before)
    },
    back: async () => {
      await page.goBack()
      await expect(sheet).toHaveCount(0)
    },
  }
}

export function lightSheet(page: Page, label: AreaLabel): LightSheet {
  const sheet = page.getByRole('dialog', { name: label, exact: true })
  const row = (habit: string): HabitRow => {
    const circle = { name: new RegExp(`^${literally(habit)}, `) }
    const name = { name: new RegExp(`^${literally(habit)}\\b`) }
    return {
      // `has` is looked for inside the line, so it starts from nothing and not from the sheet.
      line: sheet.getByRole('listitem').filter({ has: page.getByRole('button', name) }),
      circle: sheet.getByRole('checkbox', circle),
      name: sheet.getByRole('button', name),
    }
  }
  const tap = async (habit: string, checked: boolean) => {
    await expect(row(habit).circle, `${habit}, before it is tapped`).toBeChecked({ checked: !checked })
    await page.waitForTimeout(SECOND_THOUGHT_MS)
    await row(habit).circle.click()
    await expect(row(habit).circle).toBeChecked({ checked })
  }
  return {
    sheet,
    row,
    check: habit => tap(habit, true),
    undo: habit => tap(habit, false),
    month: async habit => {
      await row(habit).name.click()
      const month = monthOf(page, habit)
      await expect(month.sheet).toBeVisible()
      await expect(month.sheet.getByRole('grid')).toBeVisible()
      return month
    },
    thisWeek: async () => {
      const more = sheet.getByRole('button', { name: 'This week', expanded: false })
      if ((await more.count()) > 0) await more.click()
    },
    close: async () => {
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
    },
  }
}

/** Tap one light on the lake, or above the journal, and wait for its sheet. */
export async function openLight(page: Page, label: AreaLabel): Promise<LightSheet> {
  const { light } = await sceneReady(page)
  await light(label).click()
  const opened = lightSheet(page, label)
  await expect(opened.sheet).toBeVisible()
  return opened
}

// ============================================================================
// How a light is drawn
// ============================================================================

export interface Drawn {
  /** 0.30 to 1.00, hidden: read from the element's own style, never from words on the screen. */
  glow: number
  /** The height of the beam in pixels, as laid out. */
  tall: number
}

/**
 * The quantities one light is drawn from.
 *
 * The page holds no such number as "brightness". It holds how much paler than
 * the approved drawing a light is, and how much more radiant, either side of
 * the middle. This works the one back from the other two: the middle is 0.65,
 * the palest 0.30 and the most radiant 1.
 */
export async function drawn(page: Page, label: AreaLabel): Promise<Drawn> {
  const { light } = await sceneReady(page)
  // A light settles once nothing is over the lake.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(light(label)).not.toHaveAttribute('data-answering', 'true', { timeout: 5_000 })
  const read = () => light(label).evaluate(button => {
    const style = getComputedStyle(button)
    const pale = Number.parseFloat(style.getPropertyValue('--pale')) / 100
    const bloom = Number.parseFloat(style.getPropertyValue('--bloom'))
    const lit = bloom > 0 ? (1 + bloom) / 2 : (1 - pale) / 2
    return {
      glow: 0.3 + 0.7 * lit,
      tall: button.querySelector('.now-beam')?.getBoundingClientRect().height ?? Number.NaN,
    }
  })
  // It rises and brightens over the better part of a second. Twice the same is at rest.
  let last = await read()
  for (;;) {
    await page.waitForTimeout(200)
    const now = await read()
    if (now.tall === last.tall && now.glow === last.glow) return now
    last = now
  }
}

/** Whether a ring is going out on the water from this light at this moment. */
export async function rippling(page: Page, label: AreaLabel): Promise<boolean> {
  const { light } = await sceneReady(page)
  return (await light(label).getAttribute('data-answering')) === 'true'
}

// ============================================================================
// What may never be said
// ============================================================================

/** Words that would mean the app is keeping score, chasing, or selling back what is left of a ceiling. */
export const REPROACH = /\b(missed|overdue|behind|catch(ing)? up|you haven|streak (lost|broken)|broke your|don.t break|keep (it )?going|well done|great job|only \d+|\d+ (left|remaining|to go)|perfect)\b/i

/** Any percentage at all. Nothing in this build shows one. */
export const PERCENT = /\d\s?%/
