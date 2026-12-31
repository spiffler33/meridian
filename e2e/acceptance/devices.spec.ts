/**
 * The device pass (docs/meridian-2027/ACCEPTANCE.md), as far as a browser
 * window of a given size can stand for a device.
 *
 * At every size the protocol names, and at the two an iPhone really gives a
 * page, the lake, the journal, a light's sheet, capture and Direction are gone
 * over for controls that are too small, covered, crowded or out of reach, and
 * for words that are cut off, printed over one another or under 11 px.
 *
 * Proves: the layout holds at these sizes in these two engines.
 * Does not prove: anything about an iPhone. There is no notch and no home
 * indicator here; the insets below are Chromium's stand-in for them.
 */

import type { Locator, Page } from '@playwright/test'

import { walkthroughB } from '../fixtures/scenarios'
import { CLEAN, audit, legibility } from '../support/audit'
import { directionReady } from '../support/direction'
import { AREA_LABELS, sceneReady, settled } from '../support/scene'
import { seed } from '../support/seed'
import { SCREENS, shoot } from '../support/shots'
import { expect, test } from '../support/test'

/**
 * Words on the painting that are hard to read where they are.
 *
 * WCAG AA asks 4.5 of type this small. The floor here is 4.1, and that is a
 * finding rather than a rule: the approved colour of the date measures 4.25 on
 * the approved sky, and the supporting line 4.2 on the two shortest screens,
 * where it comes down over the hills. Anything worse than those is new.
 *
 * The mark is a logotype, which AA leaves out. It measures 3.0 on a short
 * screen with the journal open.
 */
async function hardToRead(page: Page, within: Locator): Promise<string[]> {
  return (await legibility(page, within))
    .filter(line => line.text !== 'MERIDIAN' && line.contrast < (line.large ? 3 : 4.1))
    .map(line => `${line.text} ${line.contrast}`)
}

/** Give the window an iPhone's safe areas. Chromium only. */
async function withInsets(page: Page, insets: { top: number; bottom: number; left: number; right: number }): Promise<void> {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
}

/**
 * DESIGN.md's table, in pixels of its own measuring frame. Asked of the parts by
 * name, so it holds whatever the stylesheet calls them.
 */
test('on the measuring frame everything is where the design puts it', async ({ page, wire }) => {
  await seed(page, wire, walkthroughB())
  const { now, mark, pill, pulse, lights, light, journal, today, cabin } = await sceneReady(page)
  const at = async (locator: Locator) => (await locator.boundingBox())!
  const near = (value: number, wanted: number, what: string, within = 1.5) =>
    expect.soft(Math.abs(value - wanted), `${what}: ${value.toFixed(1)}, wanted ${wanted.toFixed(1)}`).toBeLessThanOrEqual(within)
  const [W, H] = [393, 852]

  const markBox = await at(mark)
  near(markBox.y + markBox.height / 2, 0.0875 * H, 'middle of the mark', 4.5)
  near((await at(now.getByText('Tuesday, 12 January').first())).y, 0.133 * H, 'top of the date')
  const headline = now.getByRole('heading', { level: 1 }).getByText('Project sign-off').first()
  const rest = await headline.evaluate(node => parseFloat(getComputedStyle(node).fontSize))
  near(rest, 0.0905 * W, 'headline on the lake', 0.2)

  const truck = await at(today)
  near(truck.x + truck.width / 2, 0.255 * W, 'middle of the tag over the truck')
  near(truck.y, 0.371 * H, 'top of the tag over the truck')
  const house = await at(cabin)
  near(house.x + house.width / 2, 0.742 * W, 'middle of the tag over the cabin')
  near(house.y, 0.338 * H, 'top of the tag over the cabin')

  const first = await at(light('Health'))
  const last = await at(lights.last())
  near(first.x, 0.036 * W, 'left of the lights')
  near(last.x + last.width, (1 - 0.036) * W, 'right of the lights')
  near(first.y, 0.617 * H, 'top of the lights')
  near(first.height, 0.137 * H, 'height of the lights')

  const later = await at(pill)
  near(later.y, 0.777 * H, 'top of the next anchor')
  near(later.width, 0.64 * W, 'width of the next anchor')
  near(later.x, 0.18 * W, 'left of the next anchor')
  const microphone = await at(pulse)
  near(microphone.width, 0.16 * W, 'width of the microphone')
  near(H - microphone.y - microphone.height, 0.052 * H, 'under the microphone')

  await pill.click()
  await settled(page, 'open')
  const paper = await at(journal)
  near(paper.y, 0.523 * H, 'top of the paper')
  near((await at(light('Health'))).y, 0.617 * H - 0.5365 * W, 'top of the lights, lifted')
  const written = await now
    .getByRole('heading', { level: 1 })
    .last()
    .locator('*')
    .first()
    .evaluate(node => parseFloat(getComputedStyle(node).fontSize))
  near(written, 0.0821 * W, 'headline on paper', 0.2)
})

for (const screen of SCREENS) {
  const size = `${screen.width}x${screen.height}`

  test.describe(`${screen.name}, ${size}`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })

    test('the lake and the journal hold together', async ({ page, wire, browserName }) => {
      await seed(page, wire, walkthroughB())
      const { now, pill, light, journal, rows, fold, dock } = await sceneReady(page)
      await shoot(page, `${size}-rest-${browserName}`)
      expect.soft(await audit(page, now), 'at rest').toEqual(CLEAN)
      expect.soft(await hardToRead(page, now), 'on the painting, at rest').toEqual([])
      // All five lights are in the picture.
      for (const label of AREA_LABELS) await expect.soft(light(label)).toBeInViewport({ ratio: 0.98 })

      await pill.click()
      await settled(page, 'open')
      await shoot(page, `${size}-open-${browserName}`)
      expect.soft(await audit(page, now), 'open').toEqual(CLEAN)
      expect.soft(await hardToRead(page, now), 'on the painting, open').toEqual([])
      await expect.soft(fold).toBeInViewport({ ratio: 1 })
      await expect.soft(dock('Now')).toBeInViewport({ ratio: 1 })
      for (const label of AREA_LABELS) await expect.soft(light(label)).toBeInViewport({ ratio: 0.98 })
      // Every row can be reached, on a short screen by scrolling the paper.
      await rows.last().scrollIntoViewIfNeeded()
      await expect.soft(rows.last()).toBeInViewport({ ratio: 0.98 })
      await expect.soft(journal).toBeVisible()
    })

    test('sheets and capture hold together', async ({ page, wire, browserName }) => {
      await seed(page, wire, walkthroughB())
      const { light, heading, pulse, sheet } = await sceneReady(page)
      await light('Health').click()
      await expect(sheet).toBeVisible()
      await page.waitForTimeout(400)
      await shoot(page, `${size}-light-${browserName}`)
      expect.soft(await audit(page, sheet), 'a light').toEqual(CLEAN)
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)

      await heading.getByRole('button').click()
      await expect(sheet).toBeVisible()
      await page.waitForTimeout(400)
      await shoot(page, `${size}-why-${browserName}`)
      expect.soft(await audit(page, sheet), 'why now').toEqual(CLEAN)
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)

      await pulse.click()
      await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
      await page.waitForTimeout(400)
      await shoot(page, `${size}-capture-${browserName}`)
      expect.soft(await audit(page, sheet), 'capture').toEqual(CLEAN)
      await sheet.getByRole('textbox', { name: 'The note' }).fill('Lantern paper is ordered')
      await sheet.getByRole('button', { name: 'Save' }).click()
      await expect(sheet.getByRole('heading', { name: 'Saved' })).toBeVisible()
      await shoot(page, `${size}-saved-${browserName}`)
      expect.soft(await audit(page, sheet), 'saved').toEqual(CLEAN)
    })

    test('Direction holds together', async ({ page, wire, browserName }) => {
      await seed(page, wire, walkthroughB(), '/#view=direction')
      const { main, open } = await directionReady(page)
      await shoot(page, `${size}-direction-${browserName}`)
      expect.soft(await audit(page, main), 'closed').toEqual(CLEAN)
      const health = await open('Health')
      await health.getByRole('button', { name: 'Add', exact: true }).click()
      await health.getByRole('button', { name: 'With a note' }).click()
      await shoot(page, `${size}-direction-open-${browserName}`)
      expect.soft(await audit(page, main), 'an area open').toEqual(CLEAN)
    })
  })
}

test.describe('with the insets of an iPhone', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can be given safe areas')

  for (const { name, width, height, insets } of [
    { name: 'installed, default status bar', width: 393, height: 793, insets: { top: 0, bottom: 34, left: 0, right: 0 } },
    { name: 'drawn under the status bar', width: 393, height: 852, insets: { top: 59, bottom: 34, left: 0, right: 0 } },
    { name: 'on its side', width: 852, height: 393, insets: { top: 0, bottom: 21, left: 59, right: 59 } },
  ]) {
    test(`${name}, ${width}x${height}`, async ({ page, wire }) => {
      await page.setViewportSize({ width, height })
      await withInsets(page, insets)
      await seed(page, wire, walkthroughB())
      const { now, pill, pulse, mark, dock, light, sheet } = await sceneReady(page)
      await shoot(page, `insets-${width}x${height}-rest`)
      expect.soft(await audit(page, now), 'at rest').toEqual(CLEAN)
      const bottomOf = async (locator: typeof pill) => {
        const box = (await locator.boundingBox())!
        return box.y + box.height
      }
      expect.soft(await bottomOf(pulse), 'clear of the home bar').toBeLessThanOrEqual(height - insets.bottom)
      expect.soft((await mark.boundingBox())!.y, 'clear of the status bar').toBeGreaterThanOrEqual(insets.top - 22)

      await pill.click()
      await settled(page, 'open')
      await shoot(page, `insets-${width}x${height}-open`)
      expect.soft(await audit(page, now), 'open').toEqual(CLEAN)
      await expect.soft(dock('Now')).toBeInViewport({ ratio: 1 })

      await light('Health').click()
      await expect(sheet).toBeVisible()
      await page.waitForTimeout(400)
      const last = sheet.getByRole('button').last()
      await last.scrollIntoViewIfNeeded()
      expect.soft(await bottomOf(last), 'the last control clears the home bar').toBeLessThanOrEqual(height - insets.bottom)
    })
  }
})

test.describe('a sheet over an older view on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  /** Sizes a phone-width sheet has. The largest is its title. */
  const sizesIn = (page: Page) =>
    page.getByRole('dialog').evaluate(sheet => {
      const sizes = [...sheet.querySelectorAll('*')]
        .filter(element => [...element.childNodes].some(node => node.nodeType === 3 && node.textContent!.trim() !== ''))
        .map(element => parseFloat(getComputedStyle(element).fontSize))
      const box = sheet.getBoundingClientRect()
      return { largest: Math.max(...sizes), smallest: Math.min(...sizes), width: box.width, middle: box.left + box.width / 2, top: box.top }
    })

  test('capture over Pulse is a phone-width sheet with a phone\'s type', async ({ page, wire, browserName }) => {
    await seed(page, wire, walkthroughB(), '/#view=pulse')
    await page.getByRole('button', { name: 'record a pulse' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
    await page.waitForTimeout(400)
    await shoot(page, `1280x800-capture-over-pulse-${browserName}`)
    const sizes = await sizesIn(page)
    expect(sizes.width).toBeLessThanOrEqual(480)
    expect(sizes.middle).toBeCloseTo(640, 0)
    expect(sizes.largest).toBeLessThanOrEqual(36)
    expect(sizes.smallest).toBeGreaterThanOrEqual(11)
    expect(await audit(page, sheet)).toEqual(CLEAN)
  })

  test('and so it is over Tower, where a reload can leave it', async ({ page, wire, browserName }) => {
    await seed(page, wire, walkthroughB(), '/#view=tower')
    // No control in Tower opens it, but a place kept across a reload can.
    await page.evaluate(() => history.replaceState({ ...(history.state as object), layers: ['pulse'] }, ''))
    await page.reload()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: 'The note' })).toBeVisible()
    await page.waitForTimeout(400)
    await shoot(page, `1280x800-capture-over-tower-${browserName}`)
    const sizes = await sizesIn(page)
    expect(sizes.width).toBeLessThanOrEqual(480)
    expect(sizes.middle).toBeCloseTo(640, 0)
    expect(sizes.largest).toBeLessThanOrEqual(36)
    expect(sizes.smallest).toBeGreaterThanOrEqual(11)
    expect(await audit(page, sheet)).toEqual(CLEAN)
  })
})

test('nothing that can be focused drags the scene out of place', async ({ page, wire, browserName }) => {
  await seed(page, wire, walkthroughB())
  const { now, pill } = await sceneReady(page)
  const drift = () =>
    now.evaluate(node => {
      const moved: string[] = []
      for (let at: Element | null = node; at !== null; at = at.parentElement) {
        if (at.scrollTop !== 0 || at.scrollLeft !== 0) moved.push(`${at.tagName}.${at.className} ${at.scrollLeft},${at.scrollTop}`)
      }
      for (const at of node.querySelectorAll('*')) {
        if (getComputedStyle(at).overflowY === 'auto') continue
        if (at.scrollTop !== 0 || at.scrollLeft !== 0) moved.push(`${at.tagName}.${at.className} ${at.scrollLeft},${at.scrollTop}`)
      }
      return moved
    })
  // WebKit moves focus between buttons with Option held, as Safari does by default.
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (let press = 0; press < 14; press += 1) await page.keyboard.press(next)
  expect(await drift(), 'at rest').toEqual([])
  await pill.click()
  await settled(page, 'open')
  for (let press = 0; press < 18; press += 1) await page.keyboard.press(next)
  expect(await drift(), 'open').toEqual([])
})
