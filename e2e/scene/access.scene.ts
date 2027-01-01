/**
 * Without a pointer, and without a screen.
 *
 * What a keyboard reaches and in what order, where focus goes when the scene
 * changes position, and what the accessibility tree says in each: once, in
 * words, and only about what is there.
 */

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { calls, openHarness, openLayers, settledAt, travel } from './scene'

const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return ''
    return (element.getAttribute('aria-label') ?? element.textContent ?? '').trim()
  })

async function tabThrough(page: Page, presses: number): Promise<string[]> {
  const order: string[] = []
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab')
    order.push(await focused(page))
  }
  return order
}

const LIGHTS = [
  'Health, some evidence this week',
  'Work, enough for now',
  'Family, needs attention',
  'Build, needs attention',
  'Self, nothing recorded yet',
]
const PILL = '16:00 Gym, in 1 hour 45 minutes. Expand Field Journal'

test('at rest the keyboard goes down the picture, and nowhere hidden', async ({ page }) => {
  await openHarness(page)
  const order = await tabThrough(page, 11)
  expect(order[0]).toBe('Meridian, open Direction')
  expect(order[1]).toContain('Project sign-off')
  expect(order[1]).toContain('Why now?')
  expect(order.slice(2)).toEqual(['Today, open Field Journal', 'Read at the cabin', ...LIGHTS, PILL, 'Pulse, capture a note'])
  await page.keyboard.press('Tab')
  expect(['', order[0]]).toContain(await focused(page))
})

test('open, the mark and the lights are still there, then the paper from the top', async ({ page }) => {
  await openHarness(page)
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  // Reloaded, so that the keyboard starts from the top of the page rather than
  // from where the pointer last was, as browsers rightly have it.
  await page.reload()
  await page.locator('.now-frame').waitFor()
  const order = await tabThrough(page, 14)
  expect(order[0]).toBe('Meridian, open Direction')
  expect(order.slice(1, 6)).toEqual(LIGHTS)
  expect(order[6]).toBe('Tuesday, 12 January. Collapse Field Journal and return to Lakeside')
  expect(order.slice(7)).toEqual(['Mark Project sign-off done', 'Commitments', 'Now', 'Direction', 'Pulse, capture a note', 'Read', 'Year'])
})

test('a key that opens the journal goes to its header, and the key that closes it goes back', async ({ page }) => {
  await openHarness(page)
  for (const [opener, name, key] of [
    ['.now-later', PILL, 'Enter'],
    ['.now-place-day', 'Today, open Field Journal', 'Space'],
  ] as const) {
    await page.locator(opener).focus()
    await page.keyboard.press(key)
    await settledAt(page, 1)
    expect(await focused(page)).toContain('return to Lakeside')
    await expect(page.locator(opener)).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await settledAt(page, 0)
    expect(await focused(page)).toBe(name)
    await expect(page.locator(opener)).toHaveAttribute('aria-expanded', 'false')

    // And by the header itself.
    await page.keyboard.press(key)
    await settledAt(page, 1)
    await page.keyboard.press('Enter')
    await settledAt(page, 0)
    expect(await focused(page)).toBe(name)
  }
})

test('a pointer leaves focus where it was', async ({ page }) => {
  await openHarness(page)
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  expect(await focused(page)).not.toContain('return to Lakeside')
})

interface Spoken {
  role: string
  name: string
}

/**
 * What the browser actually hands to a screen reader. Playwright's own
 * snapshot reads the markup and does not honour `inert`, which is the very
 * thing in question here.
 */
async function accessibilityTree(page: Page): Promise<Spoken[]> {
  const cdp = await page.context().newCDPSession(page)
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  await cdp.detach()
  return nodes
    .filter(node => !node.ignored)
    .map(node => ({ role: String(node.role?.value ?? ''), name: String(node.name?.value ?? '') }))
}

test('each thing is said once, in either position', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'read from Chromium’s own accessibility tree')
  await openHarness(page)
  // Text is reported as it is drawn, and the kickers are drawn in capitals.
  const saying = (tree: Spoken[], role: string, part: string) =>
    tree.filter(node => node.role === role && node.name.toLowerCase().includes(part.toLowerCase()))

  const rest = await accessibilityTree(page)
  expect(saying(rest, 'heading', 'Project sign-off')).toHaveLength(1)
  expect(saying(rest, 'StaticText', 'Tuesday, 12 January')).toHaveLength(1)
  expect(saying(rest, 'StaticText', '20 min')).toHaveLength(1)
  expect(saying(rest, 'heading', 'Later today')).toHaveLength(0)
  expect(saying(rest, 'button', 'Collapse Field Journal')).toHaveLength(0)
  expect(saying(rest, 'button', PILL)).toHaveLength(1)
  for (const light of LIGHTS) expect(saying(rest, 'button', light)).toHaveLength(1)

  await page.locator('.now-later').click()
  await settledAt(page, 1)
  const open = await accessibilityTree(page)
  expect(saying(open, 'heading', 'Project sign-off')).toHaveLength(1)
  // Said by the fold it is written on; what is inside a button is not read twice.
  expect(saying(open, 'button', 'Tuesday, 12 January')).toHaveLength(1)
  expect(saying(open, 'StaticText', 'Tuesday, 12 January')).toHaveLength(1)
  expect(saying(open, 'StaticText', '20 min')).toHaveLength(1)
  expect(saying(open, 'region', 'Field Journal')).toHaveLength(1)
  expect(saying(open, 'heading', 'Later today')).toHaveLength(1)
  expect(saying(open, 'navigation', 'Meridian')).toHaveLength(1)
  expect(saying(open, 'button', 'Read at the cabin')).toHaveLength(0)
  expect(saying(open, 'button', PILL)).toHaveLength(0)
  for (const light of LIGHTS) expect(saying(open, 'button', light)).toHaveLength(1)
})

test('the position that is not showing is inert, whole', async ({ page }) => {
  await openHarness(page)
  const inert = () =>
    page.evaluate(() => ({
      overview: [...document.querySelectorAll<HTMLElement>('.now-overview')].map(part => part.inert),
      paper: document.querySelector<HTMLElement>('.now-paper')?.inert,
      headings: [...document.querySelectorAll('.now-frame h1')].filter(h => !h.closest('[inert]')).length,
    }))
  expect(await inert()).toEqual({ overview: [false, false], paper: true, headings: 1 })
  await page.locator('.now-later').click()
  // From the moment it is asked for, not from when it arrives.
  expect(await inert()).toEqual({ overview: [true, true], paper: false, headings: 1 })
  await settledAt(page, 1)
  await page.locator('.now-fold').click()
  expect(await inert()).toEqual({ overview: [false, false], paper: true, headings: 1 })
})

test('a change of heading is announced once, and a change of position is not', async ({ page }) => {
  await openHarness(page)
  const status = page.locator('.now-frame > [role="status"]')
  await expect(status).toHaveText('')
  expect(await page.locator('.now-frame [aria-live]').count(), 'no second live region').toBe(0)
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await expect(status).toHaveText('')
  await page.getByRole('button', { name: 'Mark Project sign-off done' }).click()
  await expect(status).toHaveText(/^Open until 16:00\. Project sorted/)
  await expect(page.locator('.now-lead h1')).toHaveText('Open until 16:00')
  await expect(page.locator('.now-hero h1')).toContainText('Open until 16:00')
  await expect(page.getByRole('button', { name: 'Undo Project sign-off' })).toBeVisible()
})

test('a sheet holds focus, closes alone, and gives focus back', async ({ page }) => {
  await openHarness(page)
  await page.locator('.now-later').focus()
  await page.keyboard.press('Enter')
  await settledAt(page, 1)

  await page.getByRole('button', { name: 'Health, some evidence this week' }).focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  expect(await openLayers(page)).toEqual(['journal', 'sheet:light:health'])
  await expect.poll(() => focused(page)).toBe('Close')

  // It stays inside the frame, and Tab stays inside it.
  const [dialog, frame] = await Promise.all([sheet.boundingBox(), page.locator('.now-frame').boundingBox()])
  expect(dialog && frame && dialog.x >= frame.x && dialog.x + dialog.width <= frame.x + frame.width).toBe(true)
  const controls = await sheet.getByRole('button').count()
  for (let i = 0; i < controls + 2; i += 1) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true)
  }

  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  expect(await openLayers(page), 'only the sheet').toEqual(['journal'])
  expect(await travel(page)).toBe(1)
  await expect.poll(() => focused(page)).toBe('Health, some evidence this week')
})

test('Why now opens from the heading, acts once, and closes on Back', async ({ page }) => {
  await openHarness(page)
  await page.locator('.now-sky-action').click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('Project sign-off is due by 17:00 and fits before Gym at 16:00.')
  await expect(sheet).toContainText('through Fri 29 Jan · set in Direction')
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  expect(await openLayers(page)).toEqual([])

  await page.locator('.now-sky-action').click()
  await sheet.getByRole('button', { name: 'Mark Project sign-off done' }).click()
  await expect(sheet).toHaveCount(0)
  expect(await calls(page)).toEqual(['act'])
  await expect(page.locator('.now-hero h1')).toContainText('Open until 16:00')
})

test('the microphone is asked for inside the owner’s own gesture, from either position', async ({ page }) => {
  await openHarness(page)
  await page.locator('.now-overview .now-pulse').click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  const [dialog, frame] = await Promise.all([sheet.boundingBox(), page.locator('.now-frame').boundingBox()])
  expect(dialog && frame && dialog.x >= frame.x && dialog.x + dialog.width <= frame.x + frame.width).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await page.locator('.now-later').click()
  await settledAt(page, 1)
  await page.locator('.now-dock .now-pulse').click()
  await expect(sheet).toBeVisible()
  expect(await calls(page)).toEqual(['capture in gesture', 'capture in gesture'])
})

test('a visible ring marks every control the keyboard can reach', async ({ page }) => {
  await openHarness(page)
  for (const position of [0, 1] as const) {
    if (position === 1) {
      await page.locator('.now-later').focus()
      await page.keyboard.press('Enter')
      await settledAt(page, 1)
    }
    let reached = 0
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press('Tab')
      const ring = await page.evaluate(() => {
        const element = document.activeElement
        if (!element || element === document.body) return 'nowhere'
        // On the control, or on what it is drawn with: a light wears its ring round its head.
        const drawn = [element, ...element.querySelectorAll('*')].some(part =>
          [null, '::before'].some(pseudo => {
            const style = getComputedStyle(part, pseudo)
            return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
          })
        )
        return drawn ? 'ring' : `none on ${element.className}`
      })
      // Past the last control, focus is with the browser for a moment.
      if (ring === 'nowhere') continue
      expect(ring).toBe('ring')
      reached += 1
    }
    expect(reached).toBeGreaterThanOrEqual(11)
  }
})
